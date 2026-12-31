import "server-only"

import { and, desc, eq, gte, lte, or, sql } from "drizzle-orm"

import { modernTimezone } from "@/features/reminders/domain/timezone"
import type { DatabaseExecutor } from "@/db/client"
import { timerSessions } from "@/db/schema"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import type {
  TimerFocusInterval,
  TimerMode,
  TimerSessionStatus,
  TimerSettings,
} from "@/features/timer/domain/types"

export type TimerSessionRecord = Readonly<{
  accumulatedMs: number
  createdAt: Date
  durationMinutes: number | null
  endedAt: Date | null
  id: string
  lastStartedAt: Date | null
  mode: TimerMode | null
  startedAt: Date
  status: TimerSessionStatus
  subject: string
  suspendedAt: Date | null
  updatedAt: Date
  version: number
}>

const selection = {
  accumulatedMs: timerSessions.accumulatedMs,
  createdAt: timerSessions.createdAt,
  durationMinutes: timerSessions.durationMinutes,
  endedAt: timerSessions.endedAt,
  id: timerSessions.id,
  lastStartedAt: timerSessions.lastStartedAt,
  mode: timerSessions.mode,
  startedAt: timerSessions.startedAt,
  status: timerSessions.status,
  subject: timerSessions.subject,
  suspendedAt: timerSessions.suspendedAt,
  updatedAt: timerSessions.updatedAt,
  version: timerSessions.version,
}

function sessionPredicate(
  database: DatabaseExecutor,
  access: AccessContext,
  sessionId: string,
) {
  return and(
    eq(timerSessions.id, sessionId),
    eq(timerSessions.workspaceId, access.workspaceId),
    eq(timerSessions.userId, access.userId),
  )
}

export async function findTimerSessionRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  sessionId: string,
) {
  const [record] = await database
    .select(selection)
    .from(timerSessions)
    .where(sessionPredicate(database, access, sessionId))
    .limit(1)

  return record ?? null
}

export async function findActiveTimerSessionRecord(
  database: DatabaseExecutor,
  access: AccessContext,
) {
  const [record] = await database
    .select(selection)
    .from(timerSessions)
    .where(
      and(
        eq(timerSessions.workspaceId, access.workspaceId),
        eq(timerSessions.userId, access.userId),
        or(
          eq(timerSessions.status, "running"),
          eq(timerSessions.status, "paused"),
        ),
      ),
    )
    .limit(1)

  return record ?? null
}

export async function listTimerSessionRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  /** Optional: only return records whose startedAt is on or after this date (e.g. 90 days ago). */
  since?: Date,
  /** Optional hard cap on returned rows, newest first. */
  limit?: number,
) {
  return database
    .select(selection)
    .from(timerSessions)
    .where(
      and(
        eq(timerSessions.workspaceId, access.workspaceId),
        eq(timerSessions.userId, access.userId),
        since ? gte(timerSessions.startedAt, since) : undefined,
      ),
    )
    .orderBy(desc(timerSessions.startedAt))
    .limit(limit ?? 500)
}

/**
 * Returns only the completed timer sessions whose endedAt falls within
 * [dayStart, dayEnd]. Pushes the date filter to SQL, avoiding a full-table
 * scan and in-process filtering.
 */
export async function listTodayCompletedTimerSessions(
  database: DatabaseExecutor,
  access: AccessContext,
  dayStart: Date,
  dayEnd: Date,
) {
  return database
    .select(selection)
    .from(timerSessions)
    .where(
      and(
        eq(timerSessions.workspaceId, access.workspaceId),
        eq(timerSessions.userId, access.userId),
        eq(timerSessions.status, "completed"),
        gte(timerSessions.endedAt, dayStart),
        lte(timerSessions.endedAt, dayEnd),
      ),
    )
    .orderBy(desc(timerSessions.startedAt))
}

/**
 * Aggregates the bounded chart window inside PostgreSQL. Sessions spanning
 * midnight are split at local-day boundaries, including 23/25-hour DST days.
 */
export async function listDailyStudySummaryRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  savedTimezone: string,
  since: Date,
  until?: Date,
) {
  const timezone = modernTimezone(savedTimezone)
  const rows = await database.execute(sql`
    with completed as (
      select started_at, ended_at, accumulated_ms, focus_intervals
      from ${timerSessions}
      where workspace_id = ${access.workspaceId}::uuid
        and user_id = ${access.userId}::uuid
        and status = 'completed'
        and mode is distinct from 'short-break'
        and ended_at is not null
        and ended_at >= ${since.toISOString()}::timestamptz
        ${until ? sql`and started_at < ${until.toISOString()}::timestamptz` : sql``}
    ), active_spans as (
      select span."startAt" as started_at, span."endAt" as ended_at, 1::numeric as weight
      from completed
      cross join lateral jsonb_to_recordset(coalesce(focus_intervals, '[]'::jsonb))
        as span("startAt" timestamptz, "endAt" timestamptz)
      union all
      select started_at, ended_at,
        accumulated_ms / nullif(extract(epoch from (ended_at - started_at)) * 1000, 0) as weight
      from completed
      where focus_intervals is null and accumulated_ms > 0
    ), segments as (
      select
        active_spans.weight,
        local_day,
        greatest(
          active_spans.started_at,
          local_day at time zone ${timezone}
        ) as segment_start,
        least(
          active_spans.ended_at,
          (local_day + interval '1 day') at time zone ${timezone}
        ) as segment_end
      from active_spans
      cross join lateral generate_series(
        date_trunc('day', timezone(${timezone}, active_spans.started_at)),
        date_trunc('day', timezone(${timezone}, active_spans.ended_at)),
        interval '1 day'
      ) as local_day
    ), duration_by_day as (
      select local_day, round(sum(extract(epoch from (segment_end - segment_start)) * 1000 * weight))::bigint as total
      from segments where segment_end > segment_start group by local_day
    ), count_by_day as (
      select date_trunc('day', timezone(${timezone}, ended_at)) as local_day, count(*)::integer as total
      from completed group by 1
    )
    select to_char(local_day, 'YYYY-MM-DD') as "localDate",
      coalesce(count_by_day.total, 0) as "sessionCount",
      coalesce(duration_by_day.total, 0) as "totalMs"
    from duration_by_day full join count_by_day using (local_day)
    order by local_day desc
  `)

  return rows.map((row) => ({
    localDate: String(row.localDate),
    sessionCount: Number(row.sessionCount),
    totalMs: Number(row.totalMs),
  }))
}

export async function createTimerSessionRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  subject: string,
  now: Date,
  settings: TimerSettings = { mode: "pomodoro", durationMinutes: 25 },
) {
  const [record] = await database
    .insert(timerSessions)
    .values({
      ...settings,
      focusIntervals: [],
      lastStartedAt: now,
      startedAt: now,
      subject,
      updatedAt: now,
      userId: access.userId,
      workspaceId: access.workspaceId,
    })
    .returning(selection)

  return record ?? null
}

/** Add the run being closed, while leaving older sessions without intervals readable. */
export function closeTimerFocusInterval(endedAt: Date) {
  const end = sql`${endedAt.toISOString()}::timestamptz`
  return sql<readonly TimerFocusInterval[] | null>`case
    when ${timerSessions.focusIntervals} is null or ${timerSessions.lastStartedAt} is null
      or ${timerSessions.lastStartedAt} >= ${end} then ${timerSessions.focusIntervals}
    else ${timerSessions.focusIntervals} || jsonb_build_array(jsonb_build_object('startAt', ${timerSessions.lastStartedAt}, 'endAt', ${end}))
  end`
}

export async function updateTimerSessionRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  input: Readonly<{
    accumulatedMs?: number
    endedAt?: Date | null
    expectedVersion: number
    lastStartedAt?: Date | null
    sessionId: string
    status?: TimerSessionStatus
    subject?: string
    suspendedAt?: Date | null
    updatedAt: Date
  }>,
) {
  const [record] = await database
    .update(timerSessions)
    .set({
      ...(input.accumulatedMs === undefined
        ? {}
        : { accumulatedMs: input.accumulatedMs }),
      ...(input.endedAt === undefined ? {} : { endedAt: input.endedAt }),
      ...(input.lastStartedAt === undefined
        ? {}
        : { lastStartedAt: input.lastStartedAt }),
      ...(input.lastStartedAt === null
        ? {
            focusIntervals: closeTimerFocusInterval(
              input.endedAt ?? input.updatedAt,
            ),
          }
        : {}),
      ...(input.status === undefined ? {} : { status: input.status }),
      ...(input.subject === undefined ? {} : { subject: input.subject }),
      ...(input.status === undefined
        ? {}
        : { suspendedAt: input.suspendedAt ?? null }),
      updatedAt: input.updatedAt,
      version: input.expectedVersion + 1,
    })
    .where(
      and(
        sessionPredicate(database, access, input.sessionId),
        eq(timerSessions.version, input.expectedVersion),
      ),
    )
    .returning(selection)

  return record ?? null
}
