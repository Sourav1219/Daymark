import "server-only"

import type { Database, DatabaseExecutor } from "@/db/client"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { TimerServiceError } from "@/features/timer/domain/errors"
import type { TimerSettings } from "@/features/timer/domain/types"
import { calculateTimerElapsedMs } from "@/features/timer/domain/timer"
import {
  leaveGroupStudyForTimer,
  recordGroupStudyTimerAction,
} from "@/features/timer/mutations/group-study-mutation-service"
import {
  createTimerSessionRecord,
  findActiveTimerSessionRecord,
  findTimerSessionRecord,
  updateTimerSessionRecord,
  type TimerSessionRecord,
} from "@/features/timer/repositories/timer-repository"
import { lockWorkspaceForMutation } from "@/features/workspaces/infrastructure/workspace-access-repository"
import { timerQuotaAvailable } from "@/lib/resource-quotas"

export type TimerMutationSummary = Readonly<{
  accumulatedMs: number
  endedAt: string | null
  id: string
  lastStartedAt: string | null
  status: TimerSessionRecord["status"]
  subject: string
  version: number
}>

type TimerTransition = Readonly<{
  expectedVersion: number
  sessionId: string
}>

function summary(record: TimerSessionRecord): TimerMutationSummary {
  return {
    accumulatedMs: record.accumulatedMs,
    endedAt: record.endedAt?.toISOString() ?? null,
    id: record.id,
    lastStartedAt: record.lastStartedAt?.toISOString() ?? null,
    status: record.status,
    subject: record.subject,
    version: record.version,
  }
}

function elapsedAt(record: TimerSessionRecord, now: Date) {
  return calculateTimerElapsedMs({
    accumulatedMs: record.accumulatedMs,
    lastStartedAt: record.lastStartedAt,
    nowMs: now.getTime(),
    status: record.status,
  })
}

function withTimerMutation<T>(
  database: Database,
  access: AccessContext,
  mutate: (transaction: DatabaseExecutor) => Promise<T>,
) {
  return database.transaction(async (transaction) => {
    if (!(await lockWorkspaceForMutation(transaction, access))) {
      throw new TimerServiceError(
        "FORBIDDEN",
        "Workspace access is no longer active.",
      )
    }

    return mutate(transaction)
  })
}

async function requireSession(
  database: DatabaseExecutor,
  access: AccessContext,
  sessionId: string,
) {
  const record = await findTimerSessionRecord(database, access, sessionId)
  if (!record) {
    throw new TimerServiceError("NOT_FOUND", "Timer session not found.")
  }
  return record
}

function conflict(): never {
  throw new TimerServiceError(
    "CONFLICT",
    "This timer changed elsewhere. Refresh and try again.",
  )
}

export async function startTimer(
  database: Database,
  access: AccessContext,
  subject: string,
  now = new Date(),
  settings?: TimerSettings,
) {
  return withTimerMutation(database, access, async (transaction) => {
    if (!(await timerQuotaAvailable(transaction, access.workspaceId))) {
      throw new TimerServiceError(
        "VALIDATION_ERROR",
        "This workspace has reached its retained timer-session quota.",
      )
    }
    if (await findActiveTimerSessionRecord(transaction, access)) {
      throw new TimerServiceError(
        "CONFLICT",
        "Pause or finish the current timer before starting another session.",
      )
    }

    const record = await createTimerSessionRecord(
      transaction,
      access,
      subject,
      now,
      settings,
    )
    if (!record) {
      throw new TimerServiceError("INTERNAL_ERROR", "Timer could not start.")
    }
    return summary(record)
  })
}

export async function pauseTimer(
  database: Database,
  access: AccessContext,
  command: TimerTransition,
  now = new Date(),
) {
  return withTimerMutation(database, access, async (transaction) => {
    const current = await requireSession(transaction, access, command.sessionId)
    if (
      current.version !== command.expectedVersion ||
      current.status !== "running"
    ) {
      return conflict()
    }

    const updated = await updateTimerSessionRecord(transaction, access, {
      accumulatedMs: elapsedAt(current, now),
      expectedVersion: command.expectedVersion,
      lastStartedAt: null,
      sessionId: command.sessionId,
      status: "paused",
      updatedAt: now,
    })
    if (!updated) return conflict()
    await recordGroupStudyTimerAction(transaction, access, {
      action: "paused",
      now,
      timerElapsedMs: updated.accumulatedMs,
      timerSessionId: updated.id,
    })
    return summary(updated)
  })
}

export async function resumeTimer(
  database: Database,
  access: AccessContext,
  command: TimerTransition,
  now = new Date(),
) {
  return withTimerMutation(database, access, async (transaction) => {
    const current = await requireSession(transaction, access, command.sessionId)
    if (
      current.version !== command.expectedVersion ||
      current.status !== "paused"
    ) {
      return conflict()
    }

    const updated = await updateTimerSessionRecord(transaction, access, {
      expectedVersion: command.expectedVersion,
      lastStartedAt: now,
      sessionId: command.sessionId,
      status: "running",
      updatedAt: now,
    })
    if (!updated) return conflict()
    await recordGroupStudyTimerAction(transaction, access, {
      action: "resumed",
      now,
      timerElapsedMs: updated.accumulatedMs,
      timerSessionId: updated.id,
    })
    return summary(updated)
  })
}

export async function stopTimer(
  database: Database,
  access: AccessContext,
  command: TimerTransition,
  now = new Date(),
) {
  return withTimerMutation(database, access, async (transaction) => {
    const current = await requireSession(transaction, access, command.sessionId)
    if (
      current.version !== command.expectedVersion ||
      current.status === "completed"
    ) {
      return conflict()
    }

    const updated = await updateTimerSessionRecord(transaction, access, {
      accumulatedMs: elapsedAt(current, now),
      endedAt: now,
      expectedVersion: command.expectedVersion,
      lastStartedAt: null,
      sessionId: command.sessionId,
      status: "completed",
      updatedAt: now,
    })
    if (!updated) return conflict()
    await leaveGroupStudyForTimer(transaction, access, {
      now,
      timerElapsedMs: updated.accumulatedMs,
      timerSessionId: updated.id,
    })
    return summary(updated)
  })
}

export async function stopActiveTimer(
  database: Database,
  access: AccessContext,
  sessionId: string,
  now = new Date(),
) {
  return withTimerMutation(database, access, async (transaction) => {
    const current = await findActiveTimerSessionRecord(transaction, access)
    if (!current || current.id !== sessionId) return null

    const updated = await updateTimerSessionRecord(transaction, access, {
      accumulatedMs: elapsedAt(current, now),
      endedAt: now,
      expectedVersion: current.version,
      lastStartedAt: null,
      sessionId,
      status: "completed",
      updatedAt: now,
    })
    if (!updated) return null
    await leaveGroupStudyForTimer(transaction, access, {
      now,
      timerElapsedMs: updated.accumulatedMs,
      timerSessionId: updated.id,
    })
    return summary(updated)
  })
}

/**
 * How long a timer paused by a page exit may be picked back up automatically.
 * A reload lands well inside this window; a closed tab that is reopened later
 * keeps the timer paused so the time away is never counted.
 */
export const suspendedTimerResumeWindowMs = 2 * 60 * 1_000

/**
 * Pauses the caller's running timer when the page that owns it exits (tab
 * close, reload or navigation away). Pausing instead of finishing keeps the
 * session recoverable after a reload while still stopping time from accruing
 * once nobody is watching it. Returns null when there is nothing to pause.
 */
export async function suspendActiveTimer(
  database: Database,
  access: AccessContext,
  sessionId: string,
  now = new Date(),
) {
  return withTimerMutation(database, access, async (transaction) => {
    const current = await findActiveTimerSessionRecord(transaction, access)
    if (!current || current.id !== sessionId || current.status !== "running") {
      return null
    }

    const updated = await updateTimerSessionRecord(transaction, access, {
      accumulatedMs: elapsedAt(current, now),
      expectedVersion: current.version,
      lastStartedAt: null,
      sessionId,
      status: "paused",
      suspendedAt: now,
      updatedAt: now,
    })
    if (!updated) return null
    await recordGroupStudyTimerAction(transaction, access, {
      action: "paused",
      now,
      timerElapsedMs: updated.accumulatedMs,
      timerSessionId: updated.id,
    })
    return summary(updated)
  })
}

export type ResumeSuspendedTimerResult =
  | Readonly<{ outcome: "resumed"; completionAt: number | null }>
  | Readonly<{ outcome: "running" | "skipped" }>

/**
 * Resumes a timer that {@link suspendActiveTimer} paused moments ago, as if
 * the reload never happened: the run restarts from the pause instant, so the
 * seconds spent reloading still count.
 */
export async function resumeSuspendedTimer(
  database: Database,
  access: AccessContext,
  sessionId: string,
  now = new Date(),
): Promise<ResumeSuspendedTimerResult> {
  return withTimerMutation(database, access, async (transaction) => {
    const current = await findActiveTimerSessionRecord(transaction, access)
    if (!current || current.id !== sessionId) return { outcome: "skipped" }
    if (current.status === "running") return { outcome: "running" }
    if (!current.suspendedAt) return { outcome: "skipped" }

    const pausedForMs = now.getTime() - current.suspendedAt.getTime()
    if (pausedForMs < 0 || pausedForMs > suspendedTimerResumeWindowMs) {
      return { outcome: "skipped" }
    }

    const updated = await updateTimerSessionRecord(transaction, access, {
      expectedVersion: current.version,
      lastStartedAt: current.suspendedAt,
      sessionId,
      status: "running",
      updatedAt: now,
    })
    if (!updated) return { outcome: "skipped" }
    await recordGroupStudyTimerAction(transaction, access, {
      action: "resumed",
      now,
      timerElapsedMs: updated.accumulatedMs,
      timerSessionId: updated.id,
    })
    return {
      outcome: "resumed",
      completionAt: updated.durationMinutes
        ? current.suspendedAt.getTime() +
          updated.durationMinutes * 60_000 -
          updated.accumulatedMs
        : null,
    }
  })
}

export async function editTimerSubject(
  database: Database,
  access: AccessContext,
  command: TimerTransition & Readonly<{ subject: string }>,
  now = new Date(),
) {
  return withTimerMutation(database, access, async (transaction) => {
    const current = await requireSession(transaction, access, command.sessionId)
    if (current.version !== command.expectedVersion) return conflict()

    const updated = await updateTimerSessionRecord(transaction, access, {
      expectedVersion: command.expectedVersion,
      sessionId: command.sessionId,
      subject: command.subject,
      updatedAt: now,
    })
    return updated ? summary(updated) : conflict()
  })
}
