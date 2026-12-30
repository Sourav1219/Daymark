import "server-only"
import { logger } from "@/lib/observability/logger"

import { getDatabase } from "@/db/client"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { authorizeQuestAccess } from "@/features/quests/authorization/quest-authorization"
import { getLocalDayWindow } from "@/features/quests/domain/today-window"
import { localDateForInstant } from "@/features/progression/domain/progression"
import {
  countQuestRecords,
  listQuestPriorityFacets,
  listQuestRecords,
  listQuestTypeFacets,
  summarizeTaskDays,
  type QuestListItem,
  type QuestListOptions,
} from "@/features/quests/repositories/quest-repository"
import { taskTypes } from "@/features/quests/domain/classification"
import { questPriorities } from "@/features/quests/domain/types"
import { toQuestView } from "@/features/quests/queries/quest-query-service"
import { formatTodaySchedule } from "@/features/today/domain/today-time-label"
import type {
  HomeBucket,
  HomeFilters,
  HomePage,
  TodayCard,
} from "@/features/today/types"
import type { QuestListKind } from "@/features/quests/domain/types"

export const homePageSize = 20

function homeOptions(
  bucket: HomeBucket,
  date: string,
  timezone: string,
  filters: HomeFilters,
  now: Date,
  ignoreDate = false,
): { kind: QuestListKind; options: QuestListOptions } {
  const window = getLocalDayWindow(date, timezone)
  if (!window) throw new Error("Choose a valid date.")
  const today = localDateForInstant(now, timezone)
  const searchWords = filters.search?.trim().split(/\s+/u).filter(Boolean) ?? []
  const restrictDate = !ignoreDate && !searchWords.length
  const options: QuestListOptions = {
    now,
    ...(filters.taskType !== "any" ? { taskType: filters.taskType } : {}),
    ...(filters.taskType === "custom"
      ? { customType: filters.customType }
      : {}),
    ...(filters.priority !== "any" ? { priority: filters.priority } : {}),
    ...(filters.labelId !== "any" ? { labelId: filters.labelId } : {}),
    ...(searchWords.length ? { searchWords: [...new Set(searchWords)] } : {}),
  }
  if (bucket === "active")
    return {
      kind: "active",
      options: {
        ...options,
        status: "open",
        ...(restrictDate
          ? {
              dayStart: window.start,
              dayEnd: window.end,
              includeUnscheduledForDay: date === today,
            }
          : {}),
      },
    }
  if (bucket === "completed")
    return {
      kind: "cleared",
      options: {
        ...options,
        ...(restrictDate
          ? {
              completedAfter: window.start,
              completedBefore: window.end,
            }
          : {}),
        sort: "recently-completed",
      },
    }
  if (bucket === "missed")
    return {
      kind: "active",
      options: {
        ...options,
        status: "failed",
        ...(restrictDate
          ? {
              dueAfter: window.start,
              dueBefore: window.end,
            }
          : {}),
        sort: "due-latest",
      },
    }
  return {
    kind: "deleted",
    options: {
      ...options,
      ...(restrictDate
        ? {
            deletedAfter: window.start,
            deletedBefore: window.end,
          }
        : {}),
      sort: "recently-deleted",
    },
  }
}

/** Initial Home lists in display order. Paging still fetches a single bucket. */
export async function getHomePages(
  access: AccessContext,
  date: string,
  timezone: string,
  filters: HomeFilters,
  now = new Date(),
  focusedQuestId?: string,
) {
  const [pages, facets] = await Promise.all([
    Promise.all(
      (["active", "missed", "completed"] as const).map((bucket) =>
        getHomePage(
          access,
          bucket,
          date,
          timezone,
          filters,
          0,
          now,
          focusedQuestId,
        ),
      ),
    ),
    getHomeFacets(access, now),
  ])
  return { facets, pages }
}

export async function getHomePage(
  access: AccessContext,
  bucket: HomeBucket,
  date: string,
  timezone: string,
  filters: HomeFilters,
  offset = 0,
  now = new Date(),
  focusedQuestId?: string,
): Promise<HomePage> {
  authorizeQuestAccess(access)
  const historicalActive =
    bucket === "active" &&
    date < localDateForInstant(now, timezone) &&
    !filters.search?.trim()
  const { kind, options } = homeOptions(bucket, date, timezone, filters, now)
  const database = getDatabase()
  const records = historicalActive
    ? []
    : await listQuestRecords(database, access, kind, {
        ...options,
        limit: homePageSize + 1,
        offset,
        withTotal: true,
      })
  const pageRecords = records.slice(0, homePageSize)
  function cardFrom(record: QuestListItem): TodayCard {
    const quest = toQuestView(record, new Map())
    const schedule = formatTodaySchedule(quest.startAt, quest.dueAt, timezone)
    return { ...quest, ...schedule, steps: quest.subquestCount }
  }
  const cards = pageRecords.map(cardFrom)
  if (focusedQuestId && !cards.some((card) => card.id === focusedQuestId)) {
    const focus = homeOptions(bucket, date, timezone, filters, now, true)
    const [record] = await listQuestRecords(database, access, focus.kind, {
      ...focus.options,
      questId: focusedQuestId,
      limit: 1,
    })
    if (record) cards.unshift({ ...cardFrom(record), pinned: true })
  }

  return {
    bucket,
    cards,
    hasMore: records.length > homePageSize,
    offset: offset + pageRecords.length,
    total:
      records[0]?.totalCount ?? (offset === 0 ? records.length : undefined),
  }
}

/**
 * Today's missed tasks, counted as the Missed list on Today counts them:
 * past their due time, due today, not deleted. For the bottom bar's dot.
 */
export async function countMissedToday(
  access: AccessContext,
  timezone: string,
  now = new Date(),
): Promise<number> {
  authorizeQuestAccess(access)
  const { kind, options } = homeOptions(
    "missed",
    localDateForInstant(now, timezone),
    timezone,
    { customType: null, labelId: "any", priority: "any", taskType: "any" },
    now,
  )
  return countQuestRecords(getDatabase(), access, kind, options)
}

export async function getHomeFacets(access: AccessContext, now = new Date()) {
  authorizeQuestAccess(access)
  const options = { now, status: "all" } as const
  const [typeFacets, priorityFacets] = await Promise.all([
    listQuestTypeFacets(getDatabase(), access, "active", options),
    listQuestPriorityFacets(getDatabase(), access, "active", options),
  ])
  const uniqueTypes = new Map(
    typeFacets
      .filter((facet) => taskTypes.includes(facet.taskType))
      .map((facet) => [`${facet.taskType}:${facet.customType ?? ""}`, facet]),
  )
  const typeOrder = new Map(taskTypes.map((type, index) => [type, index]))
  const types = [...uniqueTypes.values()].sort(
    (left, right) =>
      (typeOrder.get(left.taskType) ?? taskTypes.length) -
        (typeOrder.get(right.taskType) ?? taskTypes.length) ||
      (left.customType ?? "").localeCompare(right.customType ?? ""),
  )
  const presentPriorities = new Set(priorityFacets)

  return {
    priorities: questPriorities.filter((priority) =>
      presentPriorities.has(priority),
    ),
    types,
  }
}

/** Longest Home waits for the week dots before showing the page without. */
const weekMarksBudgetMs = 300

/** What a day in the week strip shows under its number. */
export type WeekMark = "missed" | "tasks"

/**
 * Marks for the week strip around `selectedDate` (Sunday to Saturday): a
 * quiet dot on days with tasks, orange when something there was missed.
 */
export async function getWeekMarks(
  access: AccessContext,
  selectedDate: string,
  timezone: string,
  now = new Date(),
): Promise<Readonly<Record<string, WeekMark>>> {
  authorizeQuestAccess(access)
  const anchor = new Date(`${selectedDate}T12:00:00Z`)
  const sunday = new Date(anchor)
  sunday.setUTCDate(anchor.getUTCDate() - anchor.getUTCDay())
  const nextSunday = new Date(sunday)
  nextSunday.setUTCDate(sunday.getUTCDate() + 7)
  const from = getLocalDayWindow(sunday.toISOString().slice(0, 10), timezone)
  const to = getLocalDayWindow(nextSunday.toISOString().slice(0, 10), timezone)
  if (!from || !to) return {}
  // The dots are a nicety: if they fail, or take longer than the budget,
  // Home opens without them rather than waiting.
  let budget: ReturnType<typeof setTimeout> | undefined
  let days: Awaited<ReturnType<typeof summarizeTaskDays>> | null
  try {
    days = await Promise.race([
      summarizeTaskDays(getDatabase(), access, {
        from: from.start,
        now,
        timezone,
        to: to.start,
        today: localDateForInstant(now, timezone),
      }),
      new Promise<null>((resolve) => {
        budget = setTimeout(() => resolve(null), weekMarksBudgetMs)
      }),
    ])
  } catch (error) {
    logger.error(
      "Week marks unavailable",
      error instanceof Error ? error : undefined,
    )
    return {}
  } finally {
    clearTimeout(budget)
  }
  if (!days) {
    console.warn(`Week marks skipped: over ${weekMarksBudgetMs}ms`)
    return {}
  }
  const marks: Record<string, WeekMark> = {}
  for (const [day, { missed, total }] of days) {
    if (total > 0) marks[day] = missed > 0 ? "missed" : "tasks"
  }
  return marks
}
