import { authorizeCronRequest } from "@/app/api/cron/cron-auth"
import { getDatabase } from "@/db/client"
import { createReminderDeliveryProvider } from "@/features/reminders/delivery/resend-reminder-provider"
import { processDueReminders } from "@/features/reminders/processing/reminder-processor"
import { readServerEnv } from "@/lib/env/server"
import { emailFromServerEnv } from "@/lib/env/schema"
import { logger } from "@/lib/observability/logger"
import {
  observeCronOutcome,
  observeReminderBacklog,
} from "@/lib/observability/metrics"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/** Backlog size at which the cron run logs an explicit warning. */
const reminderBacklogAlertThreshold = 100
// Leave at least 40 seconds for the last batch to finish within maxDuration.
const batchStartBudgetMs = 20_000
const maxBatches = 12
const noStore = { "Cache-Control": "no-store" } as const

async function handleReminderJob(request: Request): Promise<Response> {
  const env = readServerEnv()

  if (!authorizeCronRequest(request, "reminders")) {
    observeCronOutcome("reminders", "denied")
    return Response.json(
      { error: "Unauthorized." },
      { headers: noStore, status: 401 },
    )
  }

  try {
    const database = getDatabase()
    const provider = createReminderDeliveryProvider({
      apiKey: env.RESEND_API_KEY,
      appUrl: env.BETTER_AUTH_URL,
      from: env.REMINDER_FROM_EMAIL ?? emailFromServerEnv(env),
    })
    const options =
      env.VAPID_PRIVATE_KEY && env.VAPID_PUBLIC_KEY && env.VAPID_SUBJECT
        ? {
            push: {
              privateKey: env.VAPID_PRIVATE_KEY,
              publicKey: env.VAPID_PUBLIC_KEY,
              subject: env.VAPID_SUBJECT,
            },
          }
        : {}

    const deadline = Date.now() + batchStartBudgetMs
    let summary = await processDueReminders(database, provider, options)
    for (
      let batch = 1;
      batch < maxBatches && summary.remainingDue > 0 && Date.now() < deadline;
      batch++
    ) {
      const next = await processDueReminders(database, provider, options)
      summary = {
        ...next,
        pushFailures: summary.pushFailures + next.pushFailures,
        providerTimeouts: summary.providerTimeouts + next.providerTimeouts,
        cancelled: summary.cancelled + next.cancelled,
        delivered: summary.delivered + next.delivered,
        failed: summary.failed + next.failed,
        processed: summary.processed + next.processed,
        retried: summary.retried + next.retried,
      }
      if (next.processed === 0) break
    }
    observeCronOutcome(
      "reminders",
      summary.failed > 0 ||
        summary.remainingDue > 0 ||
        summary.heldStale > 0 ||
        summary.retried > 0 ||
        summary.pushFailures > 0
        ? "partial"
        : "success",
    )
    const outstanding = summary.remainingDue + summary.heldStale
    if (outstanding >= reminderBacklogAlertThreshold) {
      observeReminderBacklog(outstanding)
    }

    return Response.json(summary, {
      headers: noStore,
    })
  } catch (error) {
    logger.error(
      "Reminder processor incident",
      error instanceof Error ? error : undefined,
      {
        code:
          error instanceof Error && "code" in error
            ? String(error.code)
            : "processor_failure",
      },
    )
    observeCronOutcome("reminders", "partial")
    return Response.json(
      { error: "Reminder processing failed." },
      { headers: noStore, status: 500 },
    )
  }
}

export const GET = handleReminderJob
export const POST = handleReminderJob
