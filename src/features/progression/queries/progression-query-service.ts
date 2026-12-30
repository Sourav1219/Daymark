import "server-only"

import { getDatabase, type Database } from "@/db/client"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import {
  calculateCompletionStreak,
  dailyXpCap,
  getLevelProgress,
  localWeekBounds,
} from "@/features/progression/domain/progression"
import {
  findProgressionRecord,
  getQuestPointGoalsRecord,
  getDailyXpSummaryRecord,
  listCompletionDates,
  listXpDeltasForLocalDateRange,
  listProgressionHistoryRecords,
} from "@/features/progression/repositories/progression-repository"
import { getUserSettings } from "@/features/reminders/queries/user-settings-query-service"

const historyLimit = 50

function summarizeStreak(
  dates: readonly string[],
  week: ReturnType<typeof localWeekBounds>,
) {
  const completionDays = new Set(dates)
  return {
    ...calculateCompletionStreak(dates, week.today),
    today: week.today,
    weekDays: Array.from({ length: 7 }, (_, index) => {
      const day = new Date(week.start + "T00:00:00Z")
      day.setUTCDate(day.getUTCDate() + index)
      const date = day.toISOString().slice(0, 10)
      return { date, keptStreak: completionDays.has(date) }
    }),
  }
}

export type StreakDetails = ReturnType<typeof summarizeStreak>

export async function getCurrentCompletionStreak(
  access: AccessContext,
  options: Parameters<typeof getStreakDetails>[1],
) {
  return (await getStreakDetails(access, options)).current
}

export async function getStreakDetails(
  access: AccessContext,
  options: Readonly<{
    database?: Database
    now?: Date
    timezone: string
  }>,
) {
  const dates = await listCompletionDates(
    options.database ?? getDatabase(),
    access,
  )
  const week = localWeekBounds(options.now ?? new Date(), options.timezone)
  return summarizeStreak(dates, week)
}

export async function getDailyXpSummary(
  access: AccessContext,
  localDate: string,
  database: Database = getDatabase(),
) {
  return getDailyXpSummaryRecord(database, access, localDate)
}

export async function getProgressionDashboard(
  access: AccessContext,
  options: Readonly<{
    database?: Database
    historyDate?: string
    now?: Date
    timezone?: string
  }> = {},
) {
  const database = options.database ?? getDatabase()
  const now = options.now ?? new Date()
  const timezone =
    options.timezone ?? (await getUserSettings(access, database)).timezone
  const week = localWeekBounds(now, timezone)
  const [projection, dates, history, pointGoals, periodDeltas] =
    await Promise.all([
      findProgressionRecord(database, access),
      listCompletionDates(database, access),
      listProgressionHistoryRecords(
        database,
        access,
        historyLimit,
        options.historyDate,
      ),
      getQuestPointGoalsRecord(database, access, {
        timezone,
        today: week.today,
        weekEnd: week.end,
        weekStart: week.start,
      }),
      listXpDeltasForLocalDateRange(database, access, week.start, week.end),
    ])
  const xp = projection?.experiencePoints ?? 0
  const streak = summarizeStreak(dates, week)
  const dailyXp = Math.max(
    0,
    periodDeltas
      .filter(({ earnedForLocalDate }) => earnedForLocalDate === week.today)
      .reduce((total, { xpDelta }) => total + xpDelta, 0),
  )
  const weeklyXp = Math.max(
    0,
    periodDeltas.reduce((total, { xpDelta }) => total + xpDelta, 0),
  )
  // A goal above the daily XP cap could never be reached.
  const dailyGoal = Math.min(pointGoals.daily, dailyXpCap)
  const weeklyGoal = Math.min(pointGoals.weekly, dailyXpCap * 7)
  const progressPercent = (current: number, total: number) =>
    total > 0
      ? Math.max(0, Math.min(100, Math.floor((current / total) * 100)))
      : 0

  return {
    bestStreak: streak.best,
    currentStreak: streak.current,
    daily: {
      goal: dailyGoal,
      percent: progressPercent(dailyXp, dailyGoal),
      xp: dailyXp,
    },
    history: history.map((entry) => ({
      ...entry,
      occurredAt: entry.occurredAt.toISOString(),
    })),
    level: getLevelProgress(xp),
    timezone,
    today: week.today,
    totalXp: xp,
    /** Monday to Sunday, the points earned each day (none below zero). */
    weekDays: streak.weekDays.map(({ date, keptStreak }) => {
      return {
        date,
        keptStreak,
        xp: Math.max(
          0,
          periodDeltas
            .filter(({ earnedForLocalDate }) => earnedForLocalDate === date)
            .reduce((total, { xpDelta }) => total + xpDelta, 0),
        ),
      }
    }),
    weekly: {
      goal: weeklyGoal,
      percent: progressPercent(weeklyXp, weeklyGoal),
      xp: weeklyXp,
    },
  } as const
}
