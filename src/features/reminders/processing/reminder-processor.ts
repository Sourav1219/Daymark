import "server-only"

import type { Database, DatabaseExecutor } from "@/db/client"
import {
  ReminderProviderError,
  type ReminderDeliveryProvider,
} from "@/features/reminders/delivery/reminder-delivery-provider"
import {
  sendPushReminder,
  type PushDeliveryConfiguration,
} from "@/features/reminders/delivery/web-push-reminder-provider"
import {
  beginReminderDeliveryRecord,
  cancelClaimedReminder,
  cancelInaccessibleReminders,
  claimDueReminderRecords,
  completeReminderDeliveryRecord,
  reminderBacklog,
  failReminderDeliveryRecord,
  holdExpiredReminders,
  lockClaimedReminder,
  lockEmailReminderConsent,
  lockReminderWorkspace,
  type ClaimedReminder,
} from "@/features/reminders/repositories/reminder-repository"
import { OperationTimeoutError, withDeadline } from "@/lib/timeouts"
import { logger } from "@/lib/observability/logger"

const retryDelays = [60_000, 5 * 60_000, 15 * 60_000] as const

export type ReminderProcessorSummary = Readonly<{
  cancelled: number
  delivered: number
  failed: number
  processed: number
  pushFailures: number
  providerTimeouts: number
  retried: number
}> &
  Awaited<ReturnType<typeof reminderBacklog>>

async function deliverClaimedReminder(
  transaction: DatabaseExecutor,
  provider: ReminderDeliveryProvider,
  reminder: ClaimedReminder,
  fixedNow?: Date,
) {
  if (!(await lockReminderWorkspace(transaction, reminder.workspaceId))) {
    await cancelClaimedReminder(transaction, reminder, fixedNow ?? new Date())
    return "cancelled" as const
  }
  if (
    reminder.channel === "email" &&
    !(await lockEmailReminderConsent(transaction, reminder.userId))
  ) {
    await cancelClaimedReminder(transaction, reminder, fixedNow ?? new Date())
    return "cancelled" as const
  }
  const now = fixedNow ?? new Date()
  const eligibility = await lockClaimedReminder(transaction, reminder, now)
  if (eligibility === "held") return "held" as const
  if (eligibility === "inaccessible") {
    await cancelClaimedReminder(transaction, reminder, fixedNow ?? new Date())
    return "cancelled" as const
  }

  const delivery = await beginReminderDeliveryRecord(transaction, reminder)
  if (delivery?.status === "delivered") {
    await completeReminderDeliveryRecord(
      transaction,
      reminder,
      delivery.providerMessageId,
      delivery.deliveredAt ?? now,
      false,
    )
    return "recorded" as const
  }

  let providerMessageId: string | null = null
  try {
    if (reminder.channel === "email") {
      const receipt = await provider.send({
        idempotencyKey: reminder.idempotencyKey,
        recipientEmail: reminder.recipientEmail,
      })
      providerMessageId = receipt.providerMessageId
    }
  } catch (error) {
    const code =
      error instanceof ReminderProviderError
        ? error.code
        : error instanceof OperationTimeoutError
          ? "provider_timeout"
          : "provider_unavailable"
    const attemptedCount = reminder.attemptCount + 1
    const delay =
      retryDelays[Math.min(attemptedCount - 1, retryDelays.length - 1)] ??
      15 * 60_000
    const status = await failReminderDeliveryRecord(
      transaction,
      reminder,
      code,
      new Date(now.getTime() + delay),
      now,
    )

    logger.error(
      "Reminder delivery failed",
      error instanceof Error ? error : undefined,
      {
        attempt: attemptedCount,
        code,
        reminder_id: reminder.id,
        terminal: status === "failed",
      },
    )
    return { status, timeout: code === "provider_timeout" }
  }

  await completeReminderDeliveryRecord(
    transaction,
    reminder,
    providerMessageId,
    now,
  )
  return "delivered" as const
}

export async function processDueReminders(
  database: Database,
  provider: ReminderDeliveryProvider,
  options: Readonly<{
    batchSize?: number
    now?: Date
    push?: PushDeliveryConfiguration
  }> = {},
): Promise<ReminderProcessorSummary> {
  const now = options.now ?? new Date()
  const batchSize = Math.min(Math.max(options.batchSize ?? 3, 1), 50)
  const cancelledBeforeClaim = await cancelInaccessibleReminders(database, now)
  const claimed = await database.transaction(async (transaction) => {
    await holdExpiredReminders(transaction, now)
    return claimDueReminderRecords(transaction, now, batchSize)
  })

  let pushFailures = 0
  let providerTimeouts = 0
  const outcomes = await Promise.all(
    claimed.map(async (reminder) => {
      const outcome = await database.transaction((transaction) =>
        deliverClaimedReminder(transaction, provider, reminder, options.now),
      )

      if (typeof outcome === "object") {
        if (outcome.timeout) providerTimeouts++
        return outcome.status
      }
      // Push mirrors an already committed in-app notification.
      if (
        outcome === "delivered" &&
        options.push &&
        reminder.channel === "in_app"
      ) {
        try {
          const failed = await withDeadline(
            sendPushReminder(
              database,
              reminder.userId,
              reminder.questId,
              options.push,
            ),
            17000,
            "Push mirror",
          )
          pushFailures += failed
        } catch (error) {
          pushFailures++
          if (error instanceof OperationTimeoutError) providerTimeouts++
          logger.error(
            "Reminder push mirror failed",
            error instanceof Error ? error : undefined,
            { reminder_id: reminder.id },
          )
        }
      }
      return outcome
    }),
  )

  return {
    cancelled:
      cancelledBeforeClaim +
      outcomes.filter((outcome) => outcome === "cancelled").length,
    delivered: outcomes.filter(
      (outcome) => outcome === "delivered" || outcome === "recorded",
    ).length,
    failed: outcomes.filter((outcome) => outcome === "failed").length,
    processed: claimed.length,
    pushFailures,
    providerTimeouts,
    ...(await reminderBacklog(database, now)),
    retried: outcomes.filter((outcome) => outcome === "retrying").length,
  }
}
