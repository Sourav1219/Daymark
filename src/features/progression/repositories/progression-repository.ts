import "server-only"

import {
  and,
  asc,
  desc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lte,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import {
  modernTimezone,
  modernTimezoneNames,
} from "@/features/reminders/domain/timezone"
import type { DatabaseExecutor } from "@/db/client"
import { logger } from "@/lib/observability/logger"
import {
  activityEvents,
  tasks,
  userProgression,
  xpLedger,
  type XpLedgerReason,
} from "@/db/schema"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import type { QuestActivityEventType } from "@/features/activity-events/domain/types"
import {
  calculateFailurePenalty,
  failurePenaltyEscalation,
  maximumFailurePenalty,
  calculateQuestXp,
  calculateCompletionStreak,
  getHunterRankProgress,
  completionReward,
  dailyReward,
  localDateForInstant,
  maximumExperiencePoints,
  type HunterRank,
} from "@/features/progression/domain/progression"
import type { QuestPriority } from "@/features/quests/domain/types"

export type ProgressionMutationFeedback = Readonly<{
  caughtUpCount?: number
  currentStreak: number
  rank: HunterRank
  rankAdvanced: boolean
  personalBest?: boolean
  streakIncreased: boolean
  timezone: string
  totalXp: number
  xpDelta: number
}>

type ProgressionQuest = Readonly<{
  completedAt: Date | null
  id: string
  priority: QuestPriority
  title: string
  version: number
  xpReward: number
}>

type RecordProgressionInput = Readonly<{
  caughtUpCount?: number | undefined
  eventType: QuestActivityEventType
  idempotencyKey: string
  occurredAt: Date
  syncedAt?: Date
  previousUpdatedAt?: Date | undefined
  /** Positive XP to deduct; required for "penalty" and ignored otherwise. */
  penalty?: number
  quest: ProgressionQuest
  reason?: XpLedgerReason
  timezone: string
  type: "activity" | "award" | "penalty" | "reverse"
}>

const reversedLedger = alias(xpLedger, "reversed_ledger")

// Refunds reduce the original loss. They never change the daily reward tier.
const netDelta = sql<number>`(${xpLedger.xpDelta} + coalesce(${xpLedger.penaltyRefund}, 0))`

const effectiveAward = or(
  gt(xpLedger.xpDelta, 0),
  eq(xpLedger.reason, "quest_restore"),
)

async function currentProjection(
  database: DatabaseExecutor,
  access: AccessContext,
) {
  const [record] = await database
    .select({
      currentStreak: userProgression.currentStreak,
      experiencePoints: userProgression.experiencePoints,
    })
    .from(userProgression)
    .where(
      and(
        eq(userProgression.workspaceId, access.workspaceId),
        eq(userProgression.userId, access.userId),
      ),
    )
    .limit(1)

  return {
    currentStreak: record?.currentStreak ?? 0,
    experiencePoints: record?.experiencePoints ?? 0,
  }
}

/**
 * Authoritative XP total, summed from the ledger rather than read from the
 * projection. The projection row can be missing for a member who has not
 * earned anything yet, and it is only ever derived from this sum, so bounds
 * checks and penalty clamping must agree with it.
 */
async function currentLedgerTotal(
  database: DatabaseExecutor,
  access: AccessContext,
): Promise<number> {
  const [record] = await database
    .select({
      total: sql<number>`coalesce(sum(${netDelta}), 0)::integer`,
    })
    .from(xpLedger)
    .where(
      and(
        isNull(xpLedger.penaltyReversedAt),
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
      ),
    )

  return record?.total ?? 0
}

async function findActiveQuestAward(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
) {
  const reversal = alias(xpLedger, "quest_award_reversal")
  const [entry] = await database
    .select({
      earnedForLocalDate: xpLedger.earnedForLocalDate,
      id: xpLedger.id,
      xpDelta: xpLedger.xpDelta,
    })
    .from(xpLedger)
    .where(
      and(
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        eq(xpLedger.questId, questId),
        effectiveAward,
        notExists(
          database
            .select({ id: reversal.id })
            .from(reversal)
            .where(
              and(
                eq(reversal.workspaceId, xpLedger.workspaceId),
                eq(reversal.reversesLedgerEntryId, xpLedger.id),
              ),
            ),
        ),
      ),
    )
    .orderBy(desc(xpLedger.createdAt))
    .limit(1)

  return entry ?? null
}

async function findQuestDeleteReversal(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
) {
  const [entry] = await database
    .select({
      earnedForLocalDate: xpLedger.earnedForLocalDate,
      xpDelta: xpLedger.xpDelta,
    })
    .from(xpLedger)
    .where(
      and(
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        eq(xpLedger.questId, questId),
        eq(xpLedger.reason, "quest_delete_reversal"),
      ),
    )
    .orderBy(desc(xpLedger.createdAt))
    .limit(1)
  return entry ?? null
}

/** Use the original, undiscounted priority recorded at completion. Reopening
 * releases its tier usage. Trash reserves it because restore repays the
 * original award. Penalties and refunds never change the rate. */
export async function findAwardableQuestXp(
  database: DatabaseExecutor,
  access: AccessContext,
  input: Readonly<{
    completedAt: Date
    priority: QuestPriority
    timezone: string
  }>,
): Promise<number> {
  const priority = sql<QuestPriority>`${activityEvents.payload}->>'priority'`
  const groups = await database
    .select({
      priority,
      count: sql<number>`sum(case when ${xpLedger.reason} = 'quest_completion' then 1 else -1 end)::integer`,
      recent: sql<number>`count(*) filter (where ${xpLedger.reason} = 'quest_completion'
        and ${activityEvents.occurredAt} between now() - interval '1 minute' and now()
        and ${activityEvents.payload}->>'syncedAt' is null)::integer`,
    })
    .from(xpLedger)
    .innerJoin(activityEvents, eq(activityEvents.id, xpLedger.activityEventId))
    .where(
      and(
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        eq(
          xpLedger.earnedForLocalDate,
          localDateForInstant(input.completedAt, input.timezone),
        ),
        inArray(xpLedger.reason, ["quest_completion", "quest_reopen_reversal"]),
      ),
    )
    .groupBy(priority)

  const recent = groups.reduce((sum, group) => sum + group.recent, 0)
  if (recent === 9)
    logger.info("progression.completion_burst", { windowSeconds: 60 })
  const previousBase = groups.reduce(
    (sum, group) => sum + calculateQuestXp(group.priority) * group.count,
    0,
  )
  return completionReward(Math.max(0, previousBase), input.priority)
}

/**
 * Counts miss penalties already charged on a local date. Drives the escalating
 * cost of repeat misses within the same day.
 */
export async function countFailurePenalties(
  database: DatabaseExecutor,
  access: AccessContext,
  localDate: string,
): Promise<number> {
  const [record] = await database
    .select({ value: sql<number>`count(*)::integer` })
    .from(xpLedger)
    .where(
      and(
        isNull(xpLedger.penaltyReversedAt),
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        eq(xpLedger.reason, "quest_failure_penalty"),
        eq(xpLedger.earnedForLocalDate, localDate),
      ),
    )

  return record?.value ?? 0
}

async function rebuildProgressionProjection(
  database: DatabaseExecutor,
  access: AccessContext,
  timezone: string,
  now: Date,
) {
  const [totalRecord, activeDates] = await Promise.all([
    database
      .select({
        total: sql<number>`coalesce(sum(${netDelta}), 0)::integer`,
      })
      .from(xpLedger)
      .where(
        and(
          isNull(xpLedger.penaltyReversedAt),
          eq(xpLedger.workspaceId, access.workspaceId),
          eq(xpLedger.userId, access.userId),
        ),
      )
      .then((rows) => rows[0]),
    listCompletionDates(database, access),
  ])
  const total = totalRecord?.total ?? 0
  if (total < 0 || total > maximumExperiencePoints) {
    throw new Error("Progression XP projection exceeded its safe bounds")
  }

  const streak = calculateCompletionStreak(
    activeDates,
    localDateForInstant(now, timezone),
  )
  const rank = getHunterRankProgress(total)

  const [projection] = await database
    .insert(userProgression)
    .values({
      bestStreak: streak.best,
      currentStreak: streak.current,
      experiencePoints: total,
      hunterLevel: rank.level,
      hunterRank: rank.rank,
      lastClearedLocalDate: streak.lastClearedLocalDate,
      userId: access.userId,
      workspaceId: access.workspaceId,
    })
    .onConflictDoUpdate({
      target: [userProgression.workspaceId, userProgression.userId],
      set: {
        bestStreak: streak.best,
        currentStreak: streak.current,
        experiencePoints: total,
        hunterLevel: rank.level,
        hunterRank: rank.rank,
        lastClearedLocalDate: streak.lastClearedLocalDate,
        updatedAt: now,
        version: sql`${userProgression.version} + 1`,
      },
    })
    .returning({
      currentStreak: userProgression.currentStreak,
      experiencePoints: userProgression.experiencePoints,
      hunterRank: userProgression.hunterRank,
    })

  if (!projection) throw new Error("Unable to rebuild progression projection")
  return projection
}

export async function recordQuestProgression(
  database: DatabaseExecutor,
  access: AccessContext,
  input: RecordProgressionInput,
): Promise<ProgressionMutationFeedback> {
  const beforeXp = await currentLedgerTotal(database, access)
  const activeAward =
    input.type === "reverse"
      ? await findActiveQuestAward(database, access, input.quest.id)
      : null
  const reversedDeletion =
    input.reason === "quest_restore"
      ? await findQuestDeleteReversal(database, access, input.quest.id)
      : null
  // Debits can't spend XP already consumed by an earlier penalty. A reversal
  // still invalidates its award when a zero balance leaves nothing to debit.
  const debit = Math.min(
    Math.max(0, activeAward?.xpDelta ?? input.penalty ?? 0),
    beforeXp,
  )
  const xpDelta =
    input.type === "award"
      ? input.reason === "quest_restore"
        ? Math.abs(reversedDeletion?.xpDelta ?? 0)
        : input.quest.xpReward
      : debit === 0
        ? 0
        : -debit
  const earnedForLocalDate =
    activeAward?.earnedForLocalDate ??
    reversedDeletion?.earnedForLocalDate ??
    localDateForInstant(
      input.quest.completedAt ?? input.occurredAt,
      input.timezone,
    )
  const predictedXp = beforeXp + xpDelta
  if (predictedXp < 0 || predictedXp > maximumExperiencePoints) {
    throw new Error("Progression XP event exceeded its safe bounds")
  }
  const beforeRank = getHunterRankProgress(beforeXp)
  const predictedRank = getHunterRankProgress(predictedXp)
  const rankAdvanced = predictedRank.level > beforeRank.level
  // The task row has already changed, but its completion event is still
  // pending. Count that date exactly once, including on a same-instant redo.
  const predictedDates = await listCompletionDates(
    database,
    access,
    input.eventType === "quest_completed" ? input.quest.id : undefined,
  )
  const currentLocalDate = localDateForInstant(
    input.syncedAt ?? input.occurredAt,
    input.timezone,
  )
  const beforeStreak = calculateCompletionStreak(
    predictedDates,
    currentLocalDate,
  )
  if (input.type === "reverse" && activeAward) {
    const reversedDateIndex = predictedDates.indexOf(
      activeAward.earnedForLocalDate,
    )
    if (reversedDateIndex >= 0) predictedDates.splice(reversedDateIndex, 1)
  }
  if (input.eventType === "quest_completed" || reversedDeletion) {
    predictedDates.push(earnedForLocalDate)
  }
  const predictedStreak = calculateCompletionStreak(
    predictedDates,
    currentLocalDate,
  ).current
  const streakIncreased =
    input.type === "award" && predictedStreak > beforeStreak.current
  const personalBest =
    streakIncreased &&
    beforeStreak.best > 0 &&
    predictedStreak > beforeStreak.best

  // A streak has its own celebration. Only record a daily fox when it wins.
  const celebration =
    input.caughtUpCount && !streakIncreased
      ? { caughtUpCount: input.caughtUpCount }
      : {}

  const [event] = await database
    .insert(activityEvents)
    .values({
      actorUserId: access.userId,
      eventType: input.eventType,
      idempotencyKey: input.idempotencyKey,
      occurredAt: input.occurredAt,
      payload: {
        ...(input.syncedAt ? { syncedAt: input.syncedAt.toISOString() } : {}),
        ...(input.previousUpdatedAt
          ? { previousUpdatedAt: input.previousUpdatedAt.toISOString() }
          : {}),
        ...celebration,
        currentStreak: predictedStreak,
        priority: input.quest.priority,
        questTitle: input.quest.title,
        questVersion: input.quest.version,
        rank: predictedRank.rank,
        rankAdvanced,
        personalBest,
        streakIncreased,
        timezone: input.timezone,
        totalXp: predictedXp,
        xpDelta,
      },
      subjectId: input.quest.id,
      subjectType: "quest",
      workspaceId: access.workspaceId,
    })
    .onConflictDoNothing()
    .returning({ id: activityEvents.id })

  if (!event) {
    const current = await currentProjection(database, access)
    return {
      currentStreak: current.currentStreak,
      rank: getHunterRankProgress(current.experiencePoints).rank,
      rankAdvanced: false,
      streakIncreased: false,
      timezone: input.timezone,
      totalXp: current.experiencePoints,
      xpDelta: 0,
    }
  }

  if (input.reason && (xpDelta !== 0 || activeAward || reversedDeletion)) {
    await database.insert(xpLedger).values({
      activityEventId: event.id,
      // now() is the transaction start, shared by all misses in a sweep.
      ...(input.type === "penalty"
        ? { createdAt: sql`clock_timestamp()` }
        : {}),
      earnedForLocalDate,
      questId: input.quest.id,
      reason: input.reason,
      reversesLedgerEntryId: activeAward?.id ?? null,
      userId: access.userId,
      workspaceId: access.workspaceId,
      xpDelta,
    })
  }

  const projection = await rebuildProgressionProjection(
    database,
    access,
    input.timezone,
    input.syncedAt ?? input.occurredAt,
  )
  return {
    ...celebration,
    currentStreak: projection.currentStreak,
    rank: projection.hunterRank,
    rankAdvanced,
    personalBest,
    streakIncreased,
    timezone: input.timezone,
    totalXp: projection.experiencePoints,
    xpDelta,
  }
}

export async function findMissedEvent(
  database: DatabaseExecutor,
  access: AccessContext,
  quest: { id: string; version: number },
) {
  const [event] = await database
    .select({ id: activityEvents.id, payload: activityEvents.payload })
    .from(activityEvents)
    .where(
      and(
        eq(activityEvents.workspaceId, access.workspaceId),
        eq(activityEvents.actorUserId, access.userId),
        eq(activityEvents.subjectId, quest.id),
        eq(activityEvents.eventType, "quest_failed"),
        eq(
          activityEvents.idempotencyKey,
          `quest:${quest.id}:failed:v${quest.version}`,
        ),
      ),
    )
    .limit(1)
  return event
}

export async function reverseMissedPenalty(
  database: DatabaseExecutor,
  access: AccessContext,
  eventId: string,
  syncedAt: Date,
) {
  const [reversed] = await database
    .update(xpLedger)
    .set({ penaltyReversedAt: syncedAt })
    .where(
      and(
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        eq(xpLedger.activityEventId, eventId),
        eq(xpLedger.reason, "quest_failure_penalty"),
        isNull(xpLedger.penaltyReversedAt),
      ),
    )
    .returning({ day: xpLedger.earnedForLocalDate })
  if (!reversed) return

  // The workspace lock covers both the reversal and the original day's
  // remaining debits. Beyond this prefix even the smallest penalty is capped.
  const penalties = await database
    .select({
      id: xpLedger.id,
      original: xpLedger.xpDelta,
      refunded: xpLedger.penaltyRefund,
      priority: sql<QuestPriority>`${activityEvents.payload}->>'priority'`,
    })
    .from(xpLedger)
    .innerJoin(activityEvents, eq(activityEvents.id, xpLedger.activityEventId))
    .where(
      and(
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        eq(xpLedger.reason, "quest_failure_penalty"),
        eq(xpLedger.earnedForLocalDate, reversed.day),
        isNull(xpLedger.penaltyReversedAt),
      ),
    )
    .orderBy(
      asc(xpLedger.createdAt),
      asc(activityEvents.occurredAt),
      asc(xpLedger.id),
    )
    .limit(Math.ceil(maximumFailurePenalty / failurePenaltyEscalation))

  const corrections = penalties.flatMap((entry, index) => {
    // A low balance may have limited the original debit. Never collect
    // additional XP or refund more than the excess actually paid.
    const refund =
      -entry.original - calculateFailurePenalty(entry.priority, index)
    return refund > (entry.refunded ?? 0)
      ? [sql`(${entry.id}::uuid, ${refund}::integer)`]
      : []
  })
  if (corrections.length) {
    await database.execute(sql`
      update ${xpLedger} as ledger
      set penalty_refund = correction.refund
      from (values ${sql.join(corrections, sql`, `)}) as correction(id, refund)
      where ledger.id = correction.id
        and ledger.workspace_id = ${access.workspaceId}
        and ledger.user_id = ${access.userId}
    `)
  }
}

export async function findProgressionEventFeedback(
  database: DatabaseExecutor,
  access: AccessContext,
  idempotencyKey: string,
): Promise<ProgressionMutationFeedback | null> {
  const [event] = await database
    .select({ payload: activityEvents.payload })
    .from(activityEvents)
    .where(
      and(
        eq(activityEvents.workspaceId, access.workspaceId),
        eq(activityEvents.actorUserId, access.userId),
        eq(activityEvents.idempotencyKey, idempotencyKey),
      ),
    )
    .limit(1)

  return event
    ? {
        currentStreak: event.payload.currentStreak ?? 0,
        rank: event.payload.rank,
        rankAdvanced: event.payload.rankAdvanced,
        personalBest: event.payload.personalBest ?? false,
        streakIncreased: event.payload.streakIncreased ?? false,
        timezone: event.payload.timezone,
        totalXp: event.payload.totalXp,
        xpDelta: event.payload.xpDelta,
      }
    : null
}

// Older quick completions and some offline completions have no ledger row.
// Match the active completion and use its original zone even after travel.
const savedZone = sql`${activityEvents.payload}->>'timezone'`
const aliases = Object.entries(modernTimezoneNames).map(
  ([legacy, current]) => sql`when ${legacy} then ${current}`,
)
const eventZone = sql`case ${savedZone} ${sql.join(aliases, sql` `)} else ${savedZone} end`
const completionDate = sql<string>`(${activityEvents.occurredAt} at time zone (${eventZone}))::date`
const completionMatch = and(
  eq(activityEvents.workspaceId, tasks.workspaceId),
  eq(activityEvents.subjectId, tasks.id),
  eq(activityEvents.occurredAt, tasks.completedAt),
)
function unrewardedCompletion(
  access: AccessContext,
  pendingCompletionId?: string,
) {
  return and(
    eq(tasks.workspaceId, access.workspaceId),
    eq(activityEvents.actorUserId, access.userId),
    eq(activityEvents.eventType, "quest_completed"),
    eq(tasks.status, "completed"),
    isNull(tasks.deletedAt),
    eq(tasks.xpReward, 0),
    pendingCompletionId ? ne(tasks.id, pendingCompletionId) : undefined,
  )
}

/** XP limits affect points only. Keep one date per completion so undoing
 * one award cannot erase another completion on the same day. */
export async function listCompletionDates(
  database: DatabaseExecutor,
  access: AccessContext,
  pendingCompletionId?: string,
) {
  const awards = database
    .select({ date: xpLedger.earnedForLocalDate })
    .from(xpLedger)
    .where(
      and(
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        effectiveAward,
        notExists(
          database
            .select({ id: reversedLedger.id })
            .from(reversedLedger)
            .where(
              and(
                eq(reversedLedger.workspaceId, xpLedger.workspaceId),
                eq(reversedLedger.reversesLedgerEntryId, xpLedger.id),
              ),
            ),
        ),
      ),
    )

  const withoutXp = database
    .select({ date: completionDate })
    .from(tasks)
    .innerJoin(activityEvents, completionMatch)
    .where(unrewardedCompletion(access, pendingCompletionId))

  const rows = await awards.unionAll(withoutXp)
  return rows.map(({ date }) => date)
}

export function listXpDeltasForLocalDateRange(
  database: DatabaseExecutor,
  access: AccessContext,
  start: string,
  end: string,
) {
  return database
    .select({
      earnedForLocalDate: xpLedger.earnedForLocalDate,
      xpDelta: netDelta,
    })
    .from(xpLedger)
    .where(
      and(
        isNull(xpLedger.penaltyReversedAt),
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        gte(xpLedger.earnedForLocalDate, start),
        lte(xpLedger.earnedForLocalDate, end),
      ),
    )
}

export async function getQuestPointGoalsRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  options: Readonly<{
    today: string
    timezone: string
    weekEnd: string
    weekStart: string
  }>,
): Promise<Readonly<{ daily: number; weekly: number }>> {
  const scoreInstant = sql<Date>`case
    when ${tasks.status} = 'completed' and ${tasks.completedAt} is not null
      then ${tasks.completedAt}
    when ${tasks.status} = 'failed' and ${tasks.dueAt} is not null
      then ${tasks.dueAt}
    else coalesce(${tasks.dueAt}, ${tasks.startAt}, ${tasks.createdAt})
  end`
  const scoreLocalDate = sql<string>`to_char(timezone(${modernTimezone(options.timezone)}, ${scoreInstant}), 'YYYY-MM-DD')`
  const rows = await database
    .select({ localDate: scoreLocalDate, priority: tasks.priority })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        or(
          isNull(tasks.deletedAt),
          eq(tasks.status, "failed"),
          eq(tasks.status, "completed"),
        ),
        gte(scoreLocalDate, options.weekStart),
        lte(scoreLocalDate, options.weekEnd),
      ),
    )

  const dailyBase = new Map<string, number>()
  for (const task of rows) {
    const base = dailyBase.get(task.localDate) ?? 0
    dailyBase.set(task.localDate, base + calculateQuestXp(task.priority))
  }
  let weekly = 0
  for (const base of dailyBase.values()) weekly += dailyReward(base)
  return { daily: dailyReward(dailyBase.get(options.today) ?? 0), weekly }
}

export async function findProgressionRecord(
  database: DatabaseExecutor,
  access: AccessContext,
) {
  const [record] = await database
    .select({
      bestStreak: userProgression.bestStreak,
      experiencePoints: userProgression.experiencePoints,
      hunterLevel: userProgression.hunterLevel,
      hunterRank: userProgression.hunterRank,
      lastClearedLocalDate: userProgression.lastClearedLocalDate,
    })
    .from(userProgression)
    .where(
      and(
        eq(userProgression.workspaceId, access.workspaceId),
        eq(userProgression.userId, access.userId),
      ),
    )
    .limit(1)

  return record ?? null
}

export async function listProgressionHistoryRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  limit: number,
  localDate?: string,
) {
  const history = database
    .select({
      recordedAt: activityEvents.createdAt,
      earnedForLocalDate: xpLedger.earnedForLocalDate,
      priority: sql<QuestPriority>`${activityEvents.payload}->>'priority'`,
      eventType: activityEvents.eventType,
      occurredAt: activityEvents.occurredAt,
      questId: sql<
        string | null
      >`case when ${tasks.purgedAt} is null then ${tasks.id} end`,
      questTitle: sql<string>`case when ${tasks.purgedAt} is null then ${tasks.title} else 'Deleted task' end`,
      reason: xpLedger.reason,
      xpDelta: netDelta,
    })
    .from(xpLedger)
    .innerJoin(
      activityEvents,
      and(
        eq(activityEvents.id, xpLedger.activityEventId),
        eq(activityEvents.workspaceId, xpLedger.workspaceId),
      ),
    )
    .innerJoin(
      tasks,
      and(
        eq(tasks.id, xpLedger.questId),
        eq(tasks.workspaceId, xpLedger.workspaceId),
      ),
    )
    .where(
      and(
        isNull(xpLedger.penaltyReversedAt),
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        isNotNull(xpLedger.earnedForLocalDate),
        localDate ? eq(xpLedger.earnedForLocalDate, localDate) : undefined,
      ),
    )

  const withoutXp = database
    .select({
      recordedAt: activityEvents.createdAt,
      earnedForLocalDate: completionDate,
      priority: tasks.priority,
      eventType: activityEvents.eventType,
      occurredAt: activityEvents.occurredAt,
      questId: tasks.id,
      questTitle: tasks.title,
      reason: sql<"quest_completion">`'quest_completion'`,
      xpDelta: sql<number>`0`,
    })
    .from(tasks)
    .innerJoin(activityEvents, completionMatch)
    .where(
      and(
        unrewardedCompletion(access),
        localDate ? eq(completionDate, localDate) : undefined,
      ),
    )

  const timeline = history
    .unionAll(withoutXp)
    .orderBy(sql`"occurred_at" desc, "created_at" desc`)
  // The selected day's total includes every entry, even on days with over 50.
  return localDate ? timeline : timeline.limit(limit)
}

export async function getDailyXpSummaryRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  localDate: string,
) {
  const [record] = await database
    .select({
      earned: sql<number>`coalesce(sum(case when ${xpLedger.xpDelta} > 0 then ${xpLedger.xpDelta} else 0 end), 0)::integer`,
      lost: sql<number>`coalesce(sum(case when ${xpLedger.xpDelta} < 0 then abs(${netDelta}) else 0 end), 0)::integer`,
      net: sql<number>`coalesce(sum(${netDelta}), 0)::integer`,
    })
    .from(xpLedger)
    .where(
      and(
        isNull(xpLedger.penaltyReversedAt),
        eq(xpLedger.workspaceId, access.workspaceId),
        eq(xpLedger.userId, access.userId),
        eq(xpLedger.earnedForLocalDate, localDate),
      ),
    )

  return record ?? { earned: 0, lost: 0, net: 0 }
}
