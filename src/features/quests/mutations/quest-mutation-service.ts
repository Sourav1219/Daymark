import "server-only"

import { randomUUID } from "node:crypto"
import { classificationAfterEdit } from "@/features/quests/domain/classification"
import type { ClassifyQuestCommand } from "@/features/quests/validation/classification-validation"
import { updateQuestRecord } from "@/features/quests/repositories/quest-repository"

import { sql } from "drizzle-orm"

import type { Database, DatabaseExecutor } from "@/db/client"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { findGateRecord } from "@/features/gates/repositories/gate-repository"
import { authorizeQuestAccess } from "@/features/quests/authorization/quest-authorization"
import { QuestServiceError } from "@/features/quests/domain/errors"
import { getTodayWindow } from "@/features/quests/domain/today-window"
import { questManualOrderLimit } from "@/features/quests/domain/types"
import {
  canRestoreTrashedTask,
  canUseRestorationTimeline,
} from "@/features/quests/domain/trash-recovery"
import {
  canNestUnder,
  maxSubquestDepth,
} from "@/features/quests/domain/subquest-depth"
import {
  completeQuestRecord,
  createNextRecurringQuestRecord,
  createQuestRecord,
  editQuestRecord,
  failQuestRecord,
  firstCaughtUpCount,
  findQuestByOfflineMutationId,
  findQuestRecord,
  getQuestAncestorIds,
  hasLaterRecurringQuestRecord,
  listOverdueQuestRecords,
  pendingScheduleCandidates,
  setPendingSchedule,
  listQuestOrderRecordsForUpdate,
  purgeQuestDescendants,
  readTrashSnapshot,
  purgeTrashRecords,
  purgeQuestRecord,
  reopenQuestRecord,
  reorderQuestRecords,
  restoreQuestDescendants,
  restoreQuestRecord,
  restoreQuestWithScheduleRecord,
  softDeleteQuestDescendants,
  softDeleteQuestRecord,
  type QuestRecord,
} from "@/features/quests/repositories/quest-repository"
import { calculateNextSeriesOccurrence } from "@/features/reminders/domain/recurrence"
import { findUserSettingsRecord } from "@/features/reminders/repositories/user-settings-repository"
import {
  recurringReminderTemplates,
  scheduleRecurringReminders,
} from "@/features/reminders/repositories/reminder-repository"
import {
  calculateFailurePenalty,
  localDateForInstant,
} from "@/features/progression/domain/progression"
import {
  countFailurePenalties,
  findAwardableQuestXp,
  findMissedEvent,
  reverseMissedPenalty,
  findProgressionEventFeedback,
  recordQuestProgression,
  type ProgressionMutationFeedback,
} from "@/features/progression/repositories/progression-repository"
import type {
  CreateQuestCommand,
  EditQuestCommand,
  EditQuestScheduleCommand,
  QuestReorderCommand,
  QuestTransitionCommand,
  RescheduleQuestCommand,
  RestoreQuestCommand,
} from "@/features/quests/validation/quest-validation"
import {
  findWorkspaceAccess,
  lockWorkspaceForMutation,
} from "@/features/workspaces/infrastructure/workspace-access-repository"
import { logger } from "@/lib/observability/logger"
import { taskQuotaAvailable } from "@/lib/resource-quotas"

export type QuestMutationSummary = Readonly<{
  date?: string | null
  id: string
  progression?: ProgressionMutationFeedback
  version: number
}>

export type QuestReorderSummary = Readonly<{
  quests: readonly QuestMutationSummary[]
}>

async function recurrenceFields(
  database: DatabaseExecutor,
  access: AccessContext,
  command: Pick<CreateQuestCommand, "dueAt" | "recurrenceRule" | "startAt">,
  current?: Awaited<ReturnType<typeof findQuestRecord>>,
) {
  const settings = await findUserSettingsRecord(database, access)
  if (!settings)
    throw new QuestServiceError(
      "FORBIDDEN",
      "Timezone settings are unavailable for this workspace.",
    )
  const sameSchedule =
    current &&
    current.dueAt?.getTime() === command.dueAt?.getTime() &&
    current.startAt?.getTime() === command.startAt?.getTime()
  const scheduleTimezone =
    (sameSchedule &&
      (current.scheduleTimezone ?? current.recurrenceTimezone)) ||
    settings.timezone
  if (!command.recurrenceRule) {
    return {
      scheduleTimezone,
      recurrenceOccurrenceAt: null,
      recurrenceRule: null,
      recurrenceSequence: null,
      recurrenceSeriesId: null,
      recurrenceTimezone: null,
    } as const
  }
  return {
    recurrenceOccurrenceAt: command.dueAt ?? command.startAt,
    recurrenceRule: command.recurrenceRule,
    recurrenceSequence: current?.recurrenceSequence ?? 0,
    recurrenceSeriesId: current?.recurrenceSeriesId ?? randomUUID(),
    scheduleTimezone,
    recurrenceTimezone: scheduleTimezone,
  } as const
}

async function advanceRecurringQuest(
  database: DatabaseExecutor,
  access: AccessContext,
  quest: QuestRecord,
  advancedAt: Date,
) {
  const {
    recurrenceRule,
    recurrenceTimezone,
    recurrenceOccurrenceAt,
    recurrenceSequence,
  } = quest
  if (
    !recurrenceRule ||
    !recurrenceTimezone ||
    !recurrenceOccurrenceAt ||
    recurrenceSequence === null ||
    (await hasLaterRecurringQuestRecord(database, access, quest))
  )
    return

  const next = calculateNextSeriesOccurrence(
    recurrenceRule,
    recurrenceTimezone,
    recurrenceOccurrenceAt,
    advancedAt > recurrenceOccurrenceAt ? advancedAt : recurrenceOccurrenceAt,
    recurrenceSequence,
  )
  const queued = quest.pendingSchedule
  if (!next) {
    // An end date or occurrence limit may have passed during the pause.
    if (queued) await setPendingSchedule(database, access, quest.id, null)
    return
  }

  const reminders = queued?.advanceAt
    ? queued.reminders
    : [
        ...(queued?.reminders ?? []),
        ...(await recurringReminderTemplates(
          database,
          access,
          quest.id,
          recurrenceOccurrenceAt,
        )),
      ]
  if (!(await taskQuotaAvailable(database, access.workspaceId))) {
    await setPendingSchedule(database, access, quest.id, {
      advanceAt: queued?.advanceAt ?? advancedAt.toISOString(),
      retryAt: new Date().toISOString(),
      reminders,
    })
    return
  }

  const successor = await createNextRecurringQuestRecord(
    database,
    access,
    quest,
    next,
  )
  if (!successor) return

  if (queued) await setPendingSchedule(database, access, quest.id, null)
  const waiting = await scheduleRecurringReminders(
    database,
    access,
    successor.id,
    next.at,
    reminders,
    advancedAt,
  )
  if (waiting.length)
    await setPendingSchedule(database, access, successor.id, {
      advanceAt: null,
      retryAt: new Date().toISOString(),
      reminders: waiting,
    })
}

// Each retry re-reads the intent under the same lock as completion and
// manual creation. Moving blocked items to the back keeps other owners moving.
export async function resumePendingSchedules(
  database: Database,
  deadline: number,
  options: { now?: Date | undefined; owner?: AccessContext } = {},
) {
  const candidates = await pendingScheduleCandidates(
    database,
    50,
    options.owner,
  )
  for (const candidate of candidates) {
    if (Date.now() >= deadline) break
    const access =
      options.owner ??
      (await findWorkspaceAccess(database, {
        workspaceId: candidate.workspaceId,
        userId: candidate.userId,
      }))
    if (!access) continue
    await withWorkspaceMutation(
      database,
      access,
      async (tx) => {
        const quest = await findQuestRecord(tx, access, candidate.id)
        const queue = quest?.pendingSchedule
        if (!quest || !queue) return
        if (
          !quest.recurrenceRule ||
          !quest.recurrenceOccurrenceAt ||
          (!queue.advanceAt && quest.status !== "open") ||
          (queue.advanceAt &&
            (quest.status === "open" ||
              (await hasLaterRecurringQuestRecord(tx, access, quest))))
        ) {
          return setPendingSchedule(tx, access, quest.id, null)
        }
        const now = options.now ?? new Date()
        // Keep the original recurrence anchor but skip unavailable dates.
        // A retry must never create a task already overdue at recovery.
        if (queue.advanceAt)
          return advanceRecurringQuest(
            tx,
            access,
            quest,
            new Date(Math.max(now.getTime(), Date.parse(queue.advanceAt))),
          )
        const reminders = await scheduleRecurringReminders(
          tx,
          access,
          quest.id,
          quest.recurrenceOccurrenceAt,
          queue.reminders,
          now,
        )
        await setPendingSchedule(
          tx,
          access,
          quest.id,
          reminders.length
            ? { ...queue, retryAt: now.toISOString(), reminders }
            : null,
        )
      },
      { unavailable: undefined },
    )
  }
  return (
    (await pendingScheduleCandidates(database, 1, options.owner)).length > 0
  )
}

async function mutationFailure(
  database: DatabaseExecutor,
  access: AccessContext,
  command: QuestTransitionCommand,
  includeDeleted = false,
): Promise<never> {
  const current = await findQuestRecord(
    database,
    access,
    command.questId,
    includeDeleted,
  )

  if (!current) {
    throw new QuestServiceError("NOT_FOUND", "Task not found.")
  }

  throw new QuestServiceError(
    "CONFLICT",
    current.version === command.expectedVersion
      ? "The task changed state before this request completed."
      : "The task was updated elsewhere. Refresh and try again.",
  )
}

function summary(
  record: {
    id: string
    version: number
  },
  progression?: ProgressionMutationFeedback,
): QuestMutationSummary {
  return {
    id: record.id,
    ...(progression ? { progression } : {}),
    version: record.version,
  }
}

/**
 * Validates Gate assignment and Subquest placement before persisting:
 * the Gate must be active in this workspace, the parent Quest must exist
 * in this workspace, nesting depth stays within the deliberate limit, and
 * edits can never create a parent cycle.
 */
async function validatePlacement(
  database: DatabaseExecutor,
  access: AccessContext,
  placement: Readonly<{
    parentTaskId: string | null
    projectId: string | null
    questId?: string
  }>,
): Promise<void> {
  if (placement.projectId) {
    const gate = await findGateRecord(database, access, placement.projectId)

    if (!gate || gate.archivedAt) {
      throw new QuestServiceError(
        "VALIDATION_ERROR",
        "Choose an active List or leave the task without a List.",
      )
    }
  }

  if (!placement.parentTaskId) {
    return
  }

  if (placement.questId && placement.parentTaskId === placement.questId) {
    throw new QuestServiceError(
      "VALIDATION_ERROR",
      "A task cannot be its own subtask.",
    )
  }

  const parent = await findQuestRecord(database, access, placement.parentTaskId)

  if (!parent) {
    throw new QuestServiceError("NOT_FOUND", "Parent task not found.")
  }

  const ancestors = await getQuestAncestorIds(
    database,
    access,
    placement.parentTaskId,
  )

  if (placement.questId && ancestors.includes(placement.questId)) {
    throw new QuestServiceError(
      "VALIDATION_ERROR",
      "Subtasks cannot be nested under their own descendants.",
    )
  }

  if (!canNestUnder(ancestors.length)) {
    throw new QuestServiceError(
      "VALIDATION_ERROR",
      `Subtasks can only be nested ${maxSubquestDepth} levels deep.`,
    )
  }
}

function withWorkspaceMutation<T>(
  database: Database,
  access: AccessContext,
  mutation: (transaction: DatabaseExecutor) => Promise<T>,
  background?: { unavailable: T },
): Promise<T> {
  return database.transaction(async (transaction) => {
    // Stamp the verified context for row-level security policies before any
    // domain write; the settings are transaction-local and vanish on commit.
    await transaction.execute(sql`
      select set_config('app.user_id', ${access.userId}, true),
             set_config('app.workspace_id', ${access.workspaceId}, true)
    `)

    // A background sweep must not wait behind an active edit or provider call.
    const locked = background
      ? await lockWorkspaceForMutation(transaction, access, true)
      : await lockWorkspaceForMutation(transaction, access)
    if (!locked) {
      if (background) return background.unavailable
      throw new QuestServiceError(
        "FORBIDDEN",
        "Workspace access is no longer active.",
      )
    }

    return mutation(transaction)
  })
}

export async function createQuest(
  database: Database,
  access: AccessContext,
  command: CreateQuestCommand,
  offlineMutationId?: string,
  questId?: string,
  offlineCreatedAt?: Date,
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    if (offlineMutationId) {
      const existing = await findQuestByOfflineMutationId(
        transaction,
        access,
        offlineMutationId,
      )

      if (existing) return summary(existing)
    }

    if (!(await taskQuotaAvailable(transaction, access.workspaceId))) {
      throw new QuestServiceError(
        "VALIDATION_ERROR",
        "This workspace has reached its retained task quota.",
      )
    }

    await validatePlacement(transaction, access, {
      parentTaskId: command.parentTaskId,
      projectId: command.projectId,
    })
    const created = await createQuestRecord(transaction, access, {
      ...command,
      ...(questId ? { id: questId } : {}),
      offlineMutationId: offlineMutationId ?? null,
      offlineCreatedAt:
        offlineCreatedAt && offlineCreatedAt <= new Date()
          ? offlineCreatedAt
          : null,
      ...(await recurrenceFields(transaction, access, command)),
    })

    if (!created) {
      throw new QuestServiceError(
        "FORBIDDEN",
        "Workspace access is no longer active.",
      )
    }

    return summary(created)
  })
}

export async function editQuest(
  database: Database,
  access: AccessContext,
  command: EditQuestCommand,
  offlineMutationId?: string,
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(transaction, access, command.questId)

    if (!current) {
      throw new QuestServiceError("NOT_FOUND", "Task not found.")
    }

    if (offlineMutationId && current.offlineMutationId === offlineMutationId) {
      return summary(current)
    }

    const now = new Date()
    const rescheduled =
      current.dueAt?.getTime() !== command.dueAt?.getTime() ||
      current.startAt?.getTime() !== command.startAt?.getTime()
    if (
      rescheduled &&
      current.status === "open" &&
      current.dueAt &&
      current.dueAt < now
    ) {
      throw new QuestServiceError(
        "CONFLICT",
        "Use the missed task reschedule flow to change an elapsed deadline.",
      )
    }
    if (rescheduled && command.dueAt && command.dueAt < now) {
      throw new QuestServiceError(
        "VALIDATION_ERROR",
        "That due time has already passed. Pick a later time.",
      )
    }

    await validatePlacement(transaction, access, {
      parentTaskId:
        command.parentTaskId === current.parentTaskId
          ? null
          : command.parentTaskId,
      projectId:
        command.projectId === current.projectId ? null : command.projectId,
      questId: command.questId,
    })
    const updated = await editQuestRecord(transaction, access, {
      ...command,
      ...classificationAfterEdit(current, command.title, command.description),
      ...(command.taskType !== undefined
        ? { taskType: command.taskType, typeManual: true }
        : {}),
      ...(command.customType !== undefined
        ? { customType: command.customType, typeManual: true }
        : {}),
      ...(offlineMutationId ? { offlineMutationId } : {}),
      ...(await recurrenceFields(transaction, access, command, current)),
    })

    return updated
      ? summary(updated)
      : mutationFailure(transaction, access, command)
  })
}

export async function editQuestSchedule(
  database: Database,
  access: AccessContext,
  command: EditQuestScheduleCommand,
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(transaction, access, command.questId)
    if (!current) throw new QuestServiceError("NOT_FOUND", "Task not found.")
    if (current.version !== command.expectedVersion)
      return mutationFailure(transaction, access, command)
    if (
      current.status !== "open" ||
      (current.dueAt && current.dueAt < new Date())
    ) {
      throw new QuestServiceError(
        "CONFLICT",
        "Only open tasks without an elapsed deadline can be edited here. Use the missed task reschedule flow instead.",
      )
    }

    const now = new Date()
    if (command.startAt && command.startAt < now) {
      throw new QuestServiceError(
        "VALIDATION_ERROR",
        "That start time has already passed. Pick a later time.",
      )
    }
    if (command.dueAt && command.dueAt < now) {
      throw new QuestServiceError(
        "VALIDATION_ERROR",
        "That due time has already passed. Pick a later time.",
      )
    }

    // Omitted timestamps must retain their exact persisted instant, including
    // seconds and the selected offset during an ambiguous local minute.
    const startAt =
      command.startAt === undefined ? current.startAt : command.startAt
    const dueAt = command.dueAt === undefined ? current.dueAt : command.dueAt
    if (startAt && dueAt && dueAt <= startAt) {
      throw new QuestServiceError(
        "VALIDATION_ERROR",
        "Due time must be after start time.",
      )
    }
    if (current.recurrenceRule && !startAt && !dueAt) {
      throw new QuestServiceError(
        "VALIDATION_ERROR",
        "Recurring tasks need a start or due time.",
      )
    }

    const updated = await updateQuestRecord(
      transaction,
      access,
      command.questId,
      command.expectedVersion,
      {
        ...(command.startAt !== undefined ? { startAt: command.startAt } : {}),
        ...(command.dueAt !== undefined ? { dueAt: command.dueAt } : {}),
        ...(current.recurrenceRule
          ? await recurrenceFields(
              transaction,
              access,
              { startAt, dueAt, recurrenceRule: current.recurrenceRule },
              current,
            )
          : {}),
      },
      "active",
      "open",
    )
    return updated
      ? summary(updated)
      : mutationFailure(transaction, access, command)
  })
}

export async function classifyQuest(
  database: Database,
  access: AccessContext,
  command: ClassifyQuestCommand,
  offlineMutationId?: string,
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(transaction, access, command.questId)
    if (!current) throw new QuestServiceError("NOT_FOUND", "Task not found.")
    if (offlineMutationId && current.offlineMutationId === offlineMutationId)
      return summary(current)
    const updated = await updateQuestRecord(
      transaction,
      access,
      command.questId,
      command.expectedVersion,
      {
        ...(command.taskType !== undefined
          ? { taskType: command.taskType, typeManual: true }
          : {}),
        ...(command.customType !== undefined
          ? { customType: command.customType, typeManual: true }
          : {}),
        ...(command.priority !== undefined
          ? { priority: command.priority }
          : {}),
        ...(offlineMutationId ? { offlineMutationId } : {}),
      },
      "active",
    )
    return updated
      ? summary(updated)
      : mutationFailure(transaction, access, command)
  })
}

export async function rescheduleMissedQuest(
  database: Database,
  access: AccessContext,
  command: RescheduleQuestCommand,
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(transaction, access, command.questId)
    if (!current) throw new QuestServiceError("NOT_FOUND", "Task not found.")
    if (
      current.status === "completed" ||
      !current.dueAt ||
      current.dueAt >= new Date()
    ) {
      throw new QuestServiceError(
        "CONFLICT",
        "Only missed tasks can be rescheduled here.",
      )
    }
    // A repeating task follows its times, so it can't move to Anytime.
    if (!command.startAt && !command.dueAt && current.recurrenceRule) {
      throw new QuestServiceError(
        "CONFLICT",
        "Repeating tasks need a time. Pick a day and time instead.",
      )
    }
    if (current.version !== command.expectedVersion)
      return mutationFailure(transaction, access, command)
    // The scheduled successor owns the remaining series after a miss has
    // already advanced it. Rescheduling this missed item is a one-time retry.
    const recurrenceRule = (await hasLaterRecurringQuestRecord(
      transaction,
      access,
      current,
    ))
      ? null
      : current.recurrenceRule
    const now = new Date()
    const settings = await findUserSettingsRecord(transaction, access)
    if (!settings)
      throw new QuestServiceError(
        "FORBIDDEN",
        "Timezone settings are unavailable.",
      )
    // Preserve an elapsed task's missed activity even if the periodic sweep
    // hasn't settled it yet. A reschedule must not bypass the failure policy.
    if (current.status === "open") {
      await recordMiss(transaction, access, current, settings.timezone, now)
    }
    const updated = await updateQuestRecord(
      transaction,
      access,
      command.questId,
      command.expectedVersion,
      {
        startAt: command.startAt,
        dueAt: command.dueAt,
        status: "open",
        ...(await recurrenceFields(
          transaction,
          access,
          { ...command, recurrenceRule },
          current,
        )),
      },
      "active",
    )
    if (!updated) return mutationFailure(transaction, access, command)
    const progression = await recordQuestProgression(transaction, access, {
      eventType: "quest_reopened",
      idempotencyKey: `quest:${updated.id}:rescheduled:v${updated.version}`,
      occurredAt: now,
      quest: updated,
      timezone: settings.timezone,
      type: "activity",
    })
    return summary(updated, progression)
  })
}

async function recordMiss(
  transaction: DatabaseExecutor,
  access: AccessContext,
  quest: QuestRecord,
  fallbackZone: string,
  now: Date,
  version = quest.version,
) {
  const timezone =
    quest.scheduleTimezone ?? quest.recurrenceTimezone ?? fallbackZone
  const missedAt = quest.dueAt ?? now
  const failures = await countFailurePenalties(
    transaction,
    access,
    localDateForInstant(missedAt, timezone),
  )
  return recordQuestProgression(transaction, access, {
    eventType: "quest_failed",
    idempotencyKey: `quest:${quest.id}:failed:v${version}`,
    occurredAt: missedAt,
    syncedAt: now,
    previousUpdatedAt: quest.updatedAt,
    penalty: calculateFailurePenalty(quest.priority, failures),
    quest: { ...quest, version },
    reason: "quest_failure_penalty",
    timezone,
    type: "penalty",
  })
}

export async function completeQuest(
  database: Database,
  access: AccessContext,
  command: QuestTransitionCommand & { previousMutationId?: string | undefined },
  syncedAt: Date = new Date(),
  offlineMutationId?: string,
  recordedAt?: Date,
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(transaction, access, command.questId)

    if (!current) {
      throw new QuestServiceError("NOT_FOUND", "Task not found.")
    }

    if (
      offlineMutationId &&
      current.offlineMutationId === offlineMutationId &&
      current.status === "completed"
    ) {
      const progression = await findProgressionEventFeedback(
        transaction,
        access,
        `quest:${current.id}:completed:v${current.version}`,
      )
      if (!progression) return mutationFailure(transaction, access, command)
      return summary(current, progression)
    }

    const settings = await findUserSettingsRecord(transaction, access)
    if (!settings) {
      throw new QuestServiceError(
        "FORBIDDEN",
        "Timezone settings are unavailable for this workspace.",
      )
    }
    // Only a single, provable system miss may intervene between the queued
    // version and replay. Never rebase a completion over a user's edit.
    const missed =
      offlineMutationId &&
      current.status === "failed" &&
      current.version === command.expectedVersion + 1
        ? await findMissedEvent(transaction, access, current)
        : undefined
    if (
      !missed &&
      (current.status !== "open" || current.version !== command.expectedVersion)
    )
      return mutationFailure(transaction, access, command)
    const overdue = current.dueAt && current.dueAt < syncedAt
    if (!offlineMutationId && overdue)
      throw new QuestServiceError(
        "CONFLICT",
        "This task was missed. Reschedule it before completing it.",
      )
    const timezone =
      current.scheduleTimezone ??
      current.recurrenceTimezone ??
      settings.timezone
    const created = current.offlineCreatedAt ?? current.createdAt
    const lastChange = missed
      ? missed.payload.previousUpdatedAt &&
        new Date(missed.payload.previousUpdatedAt)
      : current.updatedAt
    const consistent =
      recordedAt &&
      created &&
      recordedAt >= created &&
      recordedAt <= syncedAt &&
      (command.expectedVersion === 1 ||
        !lastChange ||
        recordedAt >= lastChange ||
        // A queued edit may have reached the server just before this replay.
        (command.previousMutationId &&
          command.previousMutationId === current.offlineMutationId))
    const completedAt = offlineMutationId && consistent ? recordedAt : syncedAt
    const eligible =
      !offlineMutationId ||
      (consistent &&
        syncedAt.getTime() - completedAt.getTime() <= 86_400_000 &&
        (!current.dueAt || completedAt <= current.dueAt))
    if (missed && eligible)
      await reverseMissedPenalty(transaction, access, missed.id, syncedAt)
    if (!missed && overdue && !eligible)
      await recordMiss(
        transaction,
        access,
        current,
        settings.timezone,
        syncedAt,
      )
    // The stored reward is what was really granted. Restoring a deleted task
    // re-awards this stored value, so it must already reflect the daily cap
    // and minimum-age rules.
    const awardableXp = eligible
      ? await findAwardableQuestXp(transaction, access, {
          completedAt,
          priority: current.priority,
          questId: current.id,
          timezone,
        })
      : 0

    const updated = await completeQuestRecord(
      transaction,
      access,
      command.questId,
      current.version,
      completedAt,
      awardableXp,
      offlineMutationId,
      missed ? "failed" : "open",
    )

    if (!updated) {
      return mutationFailure(transaction, access, command)
    }

    if (!missed)
      await advanceRecurringQuest(transaction, access, current, syncedAt)

    const day = getTodayWindow(completedAt, settings.timezone)
    // Finishing a future task early or replaying an offline write is not
    // clearing today's plan.
    const scheduled = current.startAt ?? current.dueAt
    const caughtUpCount =
      !offlineMutationId &&
      (!scheduled || scheduled < day.end) &&
      (!current.dueAt || current.dueAt >= day.start)
        ? await firstCaughtUpCount(transaction, access, completedAt, day)
        : undefined

    const progression = await recordQuestProgression(transaction, access, {
      caughtUpCount,
      eventType: "quest_completed",
      idempotencyKey: `quest:${updated.id}:completed:v${updated.version}`,
      occurredAt: completedAt,
      quest: updated,
      reason: "quest_completion",
      ...(offlineMutationId ? { syncedAt } : {}),
      timezone,
      type: "award",
    })

    return summary(updated, progression)
  })
}

export type OverdueSweepSummary = Readonly<{
  skipped?: boolean
  failed: number
  xpLost: number
}>

/** Upper bound on tasks failed in a single sweep, keeping the work bounded. */
const overdueSweepLimit = 50

/**
 * Marks every open task whose due time has passed as missed, charging an
 * escalating XP penalty per miss within the same local day. Safe to call
 * repeatedly: each task only transitions once because the write is guarded on
 * "open", and the progression event carries a per-task idempotency key.
 *
 * Recurring series advance on a miss as well, so a skipped occurrence does not
 * stall the series.
 */
export async function failOverdueQuests(
  database: Database,
  access: AccessContext,
  now: Date = new Date(),
  budget?: { deadline: number; limit: number },
): Promise<OverdueSweepSummary> {
  authorizeQuestAccess(access)

  return withWorkspaceMutation<OverdueSweepSummary>(
    database,
    access,
    async (transaction) => {
      const overdue = await listOverdueQuestRecords(
        transaction,
        access,
        now,
        Math.min(budget?.limit ?? overdueSweepLimit, overdueSweepLimit),
      )

      if (overdue.length === 0) return { failed: 0, xpLost: 0 }

      const settings = await findUserSettingsRecord(transaction, access)
      if (!settings) {
        throw new QuestServiceError(
          "FORBIDDEN",
          "Timezone settings are unavailable for this workspace.",
        )
      }

      let failed = 0
      let xpLost = 0

      for (const quest of overdue) {
        if (budget && performance.now() >= budget.deadline) break
        const updated = await failQuestRecord(
          transaction,
          access,
          quest.id,
          quest.version,
        )

        // Completed or edited between the read and the write: leave it alone.
        if (!updated) continue

        failed += 1

        await advanceRecurringQuest(transaction, access, quest, now)

        const progression = await recordMiss(
          transaction,
          access,
          quest,
          settings.timezone,
          now,
          updated.version,
        )
        if (progression.xpDelta < 0) xpLost += Math.abs(progression.xpDelta)
      }

      return { failed, xpLost }
    },
    budget
      ? { unavailable: { failed: 0, xpLost: 0, skipped: true } }
      : undefined,
  )
}

export async function reorderQuests(
  database: Database,
  access: AccessContext,
  command: QuestReorderCommand,
): Promise<QuestReorderSummary> {
  authorizeQuestAccess(access)

  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await listQuestOrderRecordsForUpdate(
      transaction,
      access,
      questManualOrderLimit + 1,
    )

    if (current.length > questManualOrderLimit) {
      throw new QuestServiceError(
        "VALIDATION_ERROR",
        "Manual ordering supports up to 200 active tasks.",
      )
    }

    const requestedById = new Map(
      command.quests.map((quest, position) => [
        quest.questId,
        { ...quest, position },
      ]),
    )

    if (
      current.length !== command.quests.length ||
      current.some((quest) => !requestedById.has(quest.id))
    ) {
      throw new QuestServiceError(
        "CONFLICT",
        "The active task list changed. Refresh before reordering.",
      )
    }

    for (const quest of current) {
      if (requestedById.get(quest.id)?.expectedVersion !== quest.version) {
        throw new QuestServiceError(
          "CONFLICT",
          "A task was updated elsewhere. The previous order was restored.",
        )
      }
    }

    const changed = current.flatMap((quest) => {
      const requested = requestedById.get(quest.id)

      return requested && requested.position !== quest.position
        ? [{ ...quest, nextPosition: requested.position }]
        : []
    })
    const updatedCount = await reorderQuestRecords(transaction, access, changed)

    if (updatedCount !== changed.length) {
      throw new QuestServiceError(
        "CONFLICT",
        "The task order changed before it could be saved.",
      )
    }

    const currentById = new Map(current.map((quest) => [quest.id, quest]))
    const changedIds = new Set(changed.map(({ id }) => id))

    return {
      quests: command.quests.map(({ questId }) => {
        const record = currentById.get(questId)

        if (!record) {
          throw new QuestServiceError(
            "CONFLICT",
            "The active task list changed. Refresh before reordering.",
          )
        }

        return {
          id: questId,
          version: record.version + (changedIds.has(questId) ? 1 : 0),
        }
      }),
    }
  })
}

export async function reopenQuest(
  database: Database,
  access: AccessContext,
  command: QuestTransitionCommand,
  reopenedAt: Date = new Date(),
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(transaction, access, command.questId)
    if (!current) {
      throw new QuestServiceError("NOT_FOUND", "Task not found.")
    }
    const updated = await reopenQuestRecord(
      transaction,
      access,
      command.questId,
      command.expectedVersion,
    )

    if (!updated) return mutationFailure(transaction, access, command)

    const settings = await findUserSettingsRecord(transaction, access)
    if (!settings) {
      throw new QuestServiceError(
        "FORBIDDEN",
        "Timezone settings are unavailable for this workspace.",
      )
    }
    const progression = await recordQuestProgression(transaction, access, {
      eventType: "quest_reopened",
      idempotencyKey: `quest:${updated.id}:reopened:v${updated.version}`,
      occurredAt: reopenedAt,
      quest: updated,
      reason: "quest_reopen_reversal",
      timezone: settings.timezone,
      type: "reverse",
    })

    return summary(updated, progression)
  })
}

async function accountForCompletedChildren(
  tx: DatabaseExecutor,
  access: AccessContext,
  children: readonly QuestRecord[],
  timezone: string,
  at: Date,
  operation: "deleted" | "restored",
) {
  for (const child of children) {
    if (!child.xpReward) continue
    await recordQuestProgression(tx, access, {
      idempotencyKey: `quest:${child.id}:${operation}:v${child.version}`,
      occurredAt: at,
      quest: child,
      timezone,
      ...(operation === "deleted"
        ? {
            eventType: "quest_deleted" as const,
            reason: "quest_delete_reversal" as const,
            type: "reverse" as const,
          }
        : {
            eventType: "quest_restored" as const,
            reason: "quest_restore" as const,
            type: "award" as const,
          }),
    })
  }
}

export async function softDeleteQuest(
  database: Database,
  access: AccessContext,
  command: QuestTransitionCommand,
  deletedAt: Date = new Date(),
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(transaction, access, command.questId)
    if (!current) {
      throw new QuestServiceError("NOT_FOUND", "Task not found.")
    }
    const updated = await softDeleteQuestRecord(
      transaction,
      access,
      command.questId,
      command.expectedVersion,
      deletedAt,
    )

    if (!updated) return mutationFailure(transaction, access, command)

    const children = await softDeleteQuestDescendants(
      transaction,
      access,
      command.questId,
      deletedAt,
    )

    const settings = await findUserSettingsRecord(transaction, access)
    if (!settings) {
      throw new QuestServiceError(
        "FORBIDDEN",
        "Timezone settings are unavailable for this workspace.",
      )
    }
    await accountForCompletedChildren(
      transaction,
      access,
      children,
      settings.timezone,
      deletedAt,
      "deleted",
    )
    const progression = await recordQuestProgression(transaction, access, {
      eventType: "quest_deleted",
      idempotencyKey: `quest:${updated.id}:deleted:v${updated.version}`,
      occurredAt: deletedAt,
      quest: updated,
      ...(current.status === "completed"
        ? { reason: "quest_delete_reversal" as const, type: "reverse" as const }
        : { type: "activity" as const }),
      timezone: settings.timezone,
    })

    return summary(updated, progression)
  })
}

export async function restoreQuest(
  database: Database,
  access: AccessContext,
  command: QuestTransitionCommand,
  restoredAt: Date = new Date(),
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(
      transaction,
      access,
      command.questId,
      true,
    )
    if (!current) {
      throw new QuestServiceError("NOT_FOUND", "Task not found.")
    }

    const settings = await findUserSettingsRecord(transaction, access)
    if (!settings) {
      throw new QuestServiceError(
        "FORBIDDEN",
        "Timezone settings are unavailable for this workspace.",
      )
    }

    if (
      !current.deletedAt ||
      !canRestoreTrashedTask(current.deletedAt, restoredAt, settings.timezone)
    ) {
      throw new QuestServiceError(
        "CONFLICT",
        "This task can only be restored on the day it was moved to Trash.",
      )
    }
    const updated = await restoreQuestRecord(
      transaction,
      access,
      command.questId,
      command.expectedVersion,
    )

    if (!updated) {
      return mutationFailure(transaction, access, command, true)
    }

    const children = await restoreQuestDescendants(
      transaction,
      access,
      command.questId,
      current.deletedAt,
    )

    const restoreXp = current.status === "completed" && current.xpReward > 0
    await accountForCompletedChildren(
      transaction,
      access,
      children,
      settings.timezone,
      restoredAt,
      "restored",
    )
    const progression = await recordQuestProgression(transaction, access, {
      eventType: "quest_restored",
      idempotencyKey: `quest:${updated.id}:restored:v${updated.version}`,
      occurredAt: restoredAt,
      quest: updated,
      ...(restoreXp
        ? { reason: "quest_restore" as const, type: "award" as const }
        : { type: "activity" as const }),
      timezone: settings.timezone,
    })

    return summary(updated, progression)
  })
}

// Once a purge commits, give paused tasks a chance to use the new space
// today. The scheduled worker can retry if the workspace is busy.
async function resumeAfterPurge(database: Database, owner: AccessContext) {
  try {
    await resumePendingSchedules(database, Date.now() + 1000, { owner })
  } catch (error) {
    logger.error(
      "Recurring task retry after purge failed",
      error instanceof Error ? error : undefined,
    )
  }
}

export async function emptyTrash(
  database: Database,
  access: AccessContext,
  revision: string,
) {
  authorizeQuestAccess(access)
  const result = await withWorkspaceMutation(
    database,
    access,
    async (transaction) => {
      const now = new Date()
      const snapshot = await readTrashSnapshot(transaction, access, now)
      const conflict = new QuestServiceError(
        "CONFLICT",
        "Trash changed. Nothing was deleted. Review the updated list.",
      )
      if (!snapshot.count || snapshot.revision !== revision) throw conflict
      const affected = await purgeTrashRecords(transaction, access, now)
      if (affected !== snapshot.count) throw conflict
      return { count: snapshot.count }
    },
  )
  await resumeAfterPurge(database, access)
  return result
}

export async function permanentlyDeleteQuest(
  database: Database,
  access: AccessContext,
  command: QuestTransitionCommand,
  purgedAt: Date = new Date(),
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  const result = await withWorkspaceMutation(
    database,
    access,
    async (transaction) => {
      const current = await findQuestRecord(
        transaction,
        access,
        command.questId,
        true,
      )
      if (!current?.deletedAt) {
        throw new QuestServiceError(
          "NOT_FOUND",
          "Only tasks currently in Trash can be permanently deleted.",
        )
      }

      const purged = await purgeQuestRecord(
        transaction,
        access,
        command.questId,
        command.expectedVersion,
        purgedAt,
      )
      if (!purged) {
        return mutationFailure(transaction, access, command, true)
      }

      await purgeQuestDescendants(
        transaction,
        access,
        command.questId,
        current.deletedAt,
        purgedAt,
      )

      return summary(purged)
    },
  )
  await resumeAfterPurge(database, access)
  return result
}

export async function restoreQuestWithSchedule(
  database: Database,
  access: AccessContext,
  command: RestoreQuestCommand,
  restoredAt: Date = new Date(),
): Promise<QuestMutationSummary> {
  authorizeQuestAccess(access)
  return withWorkspaceMutation(database, access, async (transaction) => {
    const current = await findQuestRecord(
      transaction,
      access,
      command.questId,
      true,
    )
    if (!current) {
      throw new QuestServiceError("NOT_FOUND", "Task not found.")
    }

    const settings = await findUserSettingsRecord(transaction, access)
    if (!settings) {
      throw new QuestServiceError(
        "FORBIDDEN",
        "Timezone settings are unavailable for this workspace.",
      )
    }

    if (
      !current.deletedAt ||
      !canRestoreTrashedTask(current.deletedAt, restoredAt, settings.timezone)
    ) {
      throw new QuestServiceError(
        "CONFLICT",
        "This task can only be restored on the day it was moved to Trash.",
      )
    }

    if (
      !canUseRestorationTimeline(
        command.startAt,
        command.dueAt,
        restoredAt,
        settings.timezone,
      )
    ) {
      throw new QuestServiceError(
        "CONFLICT",
        "Restored task times must be later today and finish before midnight.",
      )
    }

    const updated = await restoreQuestWithScheduleRecord(transaction, access, {
      ...command,
      scheduleTimezone: settings.timezone,
    })
    if (!updated) {
      return mutationFailure(transaction, access, command, true)
    }

    const children = await restoreQuestDescendants(
      transaction,
      access,
      command.questId,
      current.deletedAt,
    )

    await accountForCompletedChildren(
      transaction,
      access,
      children,
      settings.timezone,
      restoredAt,
      "restored",
    )
    const progression = await recordQuestProgression(transaction, access, {
      eventType: "quest_restored",
      idempotencyKey: `quest:${updated.id}:restored:v${updated.version}`,
      occurredAt: restoredAt,
      quest: updated,
      type: "activity",
      timezone: settings.timezone,
    })

    return summary(updated, progression)
  })
}
