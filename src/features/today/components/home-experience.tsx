"use client"

import type { StreakDetails } from "@/features/progression/queries/progression-query-service"
import Link from "next/link"
import { ChevronRight, Trash2 } from "lucide-react"
import { use, useEffect, useMemo, useRef, useState, useTransition } from "react"
import { applyOfflineClassifications } from "@/features/offline/domain/classification-overlay"
import { formatZonedLocalInput } from "@/features/reminders/domain/timezone"
import { formatTodaySchedule } from "../domain/today-time-label"
import { homeQuestSnapshot } from "@/features/today/domain/home-snapshot"
import { setAppBadge } from "@/lib/platform/platform-bridge"
import {
  DeliveryContext,
  useNewTask,
} from "@/components/shell/new-task-provider"
import { toast } from "sonner"
import { TodayHeader } from "./today-header"
import { TodayPromo } from "./today-promo"
import { TodayFilters } from "./today-filters"
import { TodayTasks } from "./today-tasks"
import { TodayCaughtUp } from "./today-caught-up"
import { TodayFocusCard } from "./today-focus-card"
import { TodaySummary } from "./today-summary"
import { TodayListsSkeleton, TodaySummarySkeleton } from "./today-skeleton"
import { TodayStatusTabs, todayBucketElementId } from "./today-status-tabs"
import type { DailyStudySummaryView } from "@/features/timer/domain/types"
import type { ReminderInboxData } from "@/features/reminders/domain/types"
import {
  resolveClassification,
  typeLabels,
  type TaskClassification,
} from "@/features/quests/domain/classification"
import {
  loadHomeFacets,
  loadHomePage,
  loadHomePages,
} from "@/features/today/application/home-actions"
import type { QuestPriority } from "@/features/quests/domain/types"
import type {
  HomeBucket,
  HomeFacets,
  HomeFilters,
  HomePage,
  TodayCard,
} from "@/features/today/types"
import type { LabelView } from "@/features/labels/domain/types"
import { useOptionalOffline } from "@/features/offline/components/offline-provider"

const homeBucketTitles: Record<HomeBucket, string> = {
  active: "My tasks",
  missed: "Missed",
  completed: "Completed",
  deleted: "Recently deleted",
}

const homeBucketOrder: Record<HomeBucket, number> = {
  active: 0,
  missed: 1,
  completed: 2,
  deleted: 3,
}

function isDefaultFilter(filters: HomeFilters, activeLabelId: string) {
  return (
    filters.taskType === "any" &&
    filters.priority === "any" &&
    filters.labelId === activeLabelId &&
    !filters.search?.trim()
  )
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function scoreCard(
  card: TodayCard,
  normalizedQuery: string,
  queryWords: readonly string[],
): number {
  if (!normalizedQuery) return 0

  const title = (card.title || "").toLowerCase()
  const desc = (card.description || "").toLowerCase()
  const classification = resolveClassification(card)
  const customType = (
    classification.customType ||
    card.customType ||
    ""
  ).toLowerCase()
  const typeLabel = (typeLabels[classification.taskType] || "").toLowerCase()

  // Case-insensitive match: every word in the query must match title, description, or type
  const allMatch = queryWords.every(
    (w) =>
      title.includes(w) ||
      desc.includes(w) ||
      customType.includes(w) ||
      typeLabel.includes(w),
  )
  if (!allMatch) return -1

  let score = 0

  // Exact title match -> top score
  if (title === normalizedQuery) {
    score += 1000
  }
  // Title starts with full query
  else if (title.startsWith(normalizedQuery)) {
    score += 500
  }
  // Title contains full query -> scaled by earliest occurrence
  else if (title.includes(normalizedQuery)) {
    const idx = title.indexOf(normalizedQuery)
    score += Math.max(100, 350 - idx * 10)
  }

  // Word boundary matches in title (e.g. "cl" matches "Reply to [cl]ient")
  for (const w of queryWords) {
    if (title.startsWith(w)) {
      score += 200
    } else {
      const boundaryRegex = new RegExp(`(?:^|\\s|[._-])${escapeRegExp(w)}`, "i")
      if (boundaryRegex.test(title)) {
        score += 150
      }
    }
  }

  // Matches in description
  if (desc && desc.includes(normalizedQuery)) {
    score += 40
  }

  // Matches in category/type
  if (
    typeLabel.includes(normalizedQuery) ||
    customType.includes(normalizedQuery)
  ) {
    score += 30
  }

  return score
}

export function HomeExperience(
  props: Readonly<{
    activeLabelId: string
    facets: HomeFacets
    focusedQuestId?: string | undefined
    history: readonly DailyStudySummaryView[]
    inbox: ReminderInboxData
    initialPages: readonly HomePage[]
    labels: readonly LabelView[]
    referenceNow: string
    selectedDate: string
    streak: number
    streakDetails?: StreakDetails | undefined
    timezone: string
    todayDate: string
    userName?: string
    /** Dots for the week strip: days with tasks, and ones with a miss. */
    weekMarks?: Readonly<Record<string, "missed" | "tasks">> | undefined
    /** A picked day is loading: its parts show as skeletons in place. */
    loadingDay?: boolean | undefined
    /** Picks a day without a page load (see TodayHeader). */
    onDateNavigate?: ((date: string) => boolean | void) | undefined
    /** Tasks deleted today, still restorable: shows the Trash row. */
    deletedToday?: number | undefined
  }>,
) {
  const newTask = useNewTask()
  const [filters, setFilters] = useState<HomeFilters>({
    customType: null,
    taskType: "any",
    priority: "any",
    labelId: props.activeLabelId,
  })
  const [loadedFilters, setLoadedFilters] = useState<HomeFilters | null>(
    filters,
  )
  const [pages, setPages] = useState(props.initialPages)
  const [facets, setFacets] = useState(props.facets)
  const [lastInitialPages, setLastInitialPages] = useState(props.initialPages)
  if (lastInitialPages !== props.initialPages) {
    setLastInitialPages(props.initialPages)
    setPages(props.initialPages)
    setFacets(props.facets)
    // A targeted lookup means the current list did not contain the save.
    // Clear a conflicting local search only on that navigation.
    const nextFilters =
      props.focusedQuestId && use(DeliveryContext)?.id === props.focusedQuestId
        ? {
            customType: null,
            taskType: "any" as const,
            priority: "any" as const,
            labelId: props.activeLabelId,
          }
        : filters.labelId === props.activeLabelId
          ? filters
          : { ...filters, labelId: props.activeLabelId }
    if (nextFilters !== filters) setFilters(nextFilters)
    setLoadedFilters(
      isDefaultFilter(nextFilters, props.activeLabelId) ? nextFilters : null,
    )
  }
  const [pending, startTransition] = useTransition()
  const [loadingBucket, setLoadingBucket] = useState<HomeBucket | null>(null)
  const requestId = useRef(0)
  const [failedSearch, setFailedSearch] = useState<HomeFilters | null>(null)
  const offline = useOptionalOffline()
  const historical = props.selectedDate < props.todayDate
  const resultsReady = loadedFilters === filters
  const filtered =
    !isDefaultFilter(filters, props.activeLabelId) ||
    props.activeLabelId !== "any"
  /** Today with nothing at all yet: the summary card already invites the
   * first task, so the lists, filters and their empty card stay hidden. */
  const freshDay =
    !historical &&
    filters.taskType === "any" &&
    filters.priority === "any" &&
    !filters.search?.trim() &&
    pages
      .filter((page) => page.bucket !== "deleted")
      .every((page) => page.cards.length === 0)
  /** A task already finished today: the streak is safe, so the daily streak
   * card has nothing to ask (and, not shown, it keeps its once-a-day claim). */
  const finishedToday = props.initialPages.some(
    (page) =>
      page.bucket === "completed" &&
      page.cards.some((card) => card.status === "completed"),
  )
  const snapshotLabels = offline?.snapshotLabels
  useEffect(() => {
    if (!snapshotLabels || offline?.isOffline) return
    void snapshotLabels(props.labels).catch(() =>
      toast.error("Labels could not be saved offline."),
    )
  }, [props.labels, offline?.isOffline, snapshotLabels])
  const snapshotQuests = offline?.snapshotQuests
  useEffect(() => {
    if (!snapshotQuests || offline?.isOffline || filtered || props.loadingDay)
      return
    const cards = pages
      .filter((page) => page.bucket !== "deleted")
      .flatMap((page) => page.cards)
      .filter((card) => !card.pinned)
    void snapshotQuests(cards.map(homeQuestSnapshot), props.selectedDate).catch(
      () => {},
    )
  }, [
    snapshotQuests,
    offline?.isOffline,
    pages,
    filtered,
    props.loadingDay,
    props.selectedDate,
  ])
  useEffect(() => {
    if (props.selectedDate !== props.todayDate || filtered || props.loadingDay)
      return
    const active = props.initialPages.find((page) => page.bucket === "active")
    void setAppBadge(active?.total ?? active?.cards.length ?? 0)
  }, [
    filtered,
    props.initialPages,
    props.loadingDay,
    props.selectedDate,
    props.todayDate,
  ])

  function changeFilters(next: HomeFilters) {
    setFilters(next)
    if (isDefaultFilter(next, props.activeLabelId)) {
      setPages(props.initialPages)
      setFacets(props.facets)
      setLoadedFilters(next)
    }
  }

  useEffect(() => {
    const request = ++requestId.current
    if (offline?.isOffline || isDefaultFilter(filters, props.activeLabelId))
      return
    let cancelled = false
    const isSearching = Boolean(filters.search?.trim())

    // For live searching, debounce the background server sync (600ms) to avoid lagging the client
    // while client-side filtering responds instantaneously at 0ms.
    const timer = isSearching
      ? setTimeout(executeFetch, 600)
      : (executeFetch(), null)

    function executeFetch() {
      if (isSearching) {
        // Quiet background fetch without setting pending = true to keep UI subtle and fast
        void runBackgroundFetch()
      } else {
        startTransition(runBackgroundFetch)
      }
    }

    async function runBackgroundFetch() {
      try {
        const loaded = await loadHomePages({
          date: props.selectedDate,
          filters,
        })
        if (!cancelled && request === requestId.current) {
          startTransition(() => {
            setPages(loaded.pages)
            setFacets(loaded.facets)
            setLoadedFilters(filters)
            setFailedSearch(null)
          })
        }
      } catch {
        if (cancelled || request !== requestId.current) return
        if (isSearching) setFailedSearch(filters)
        else toast.error("Could not load filtered tasks. Please retry.")
      }
    }

    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [
    filters,
    props.initialPages,
    props.selectedDate,
    props.activeLabelId,
    offline?.isOffline,
  ])

  function more(bucket: HomeBucket) {
    const page = pages.find((item) => item.bucket === bucket)
    if (!page || !resultsReady || loadingBucket || pending) return
    const request = requestId.current
    setLoadingBucket(bucket)
    startTransition(async () => {
      try {
        const next = await loadHomePage({
          bucket,
          date: props.selectedDate,
          filters,
          offset: page.offset,
        })
        if (request === requestId.current)
          setPages((current) =>
            current.map((item) =>
              item.bucket === bucket
                ? {
                    ...next,
                    total: next.total ?? item.total,
                    cards: [
                      ...item.cards,
                      ...next.cards.filter(
                        (card) => !item.cards.some((old) => old.id === card.id),
                      ),
                    ],
                  }
                : item,
            ),
          )
      } catch {
        toast.error("Could not load more tasks. Please retry.")
      } finally {
        setLoadingBucket(null)
      }
    })
  }

  function classified(
    id: string,
    value: TaskClassification,
    version: number,
    priority?: QuestPriority,
  ) {
    if (!offline?.isOffline)
      void loadHomeFacets()
        .then(setFacets)
        .catch(() => {})
    setPages((current) =>
      current.map((page) => ({
        ...page,
        cards: page.cards.map((card) =>
          card.id === id
            ? {
                ...card,
                ...value,
                ...(priority ? { priority } : {}),
                version,
              }
            : card,
        ),
      })),
    )
  }

  const searchQuery = filters.search?.trim() ?? ""
  const normalizedQuery = searchQuery.toLowerCase()
  const queryWords = useMemo(
    () => normalizedQuery.split(/\s+/).filter(Boolean),
    [normalizedQuery],
  )

  const pendingEdits = offline?.pendingEdits
  const offlineCompleted = offline?.offlineCompletedIds
  const offlineDeleted = offline?.offlineDeletedIds
  const editedPages = useMemo(() => {
    if (
      !pendingEdits?.length &&
      !offlineCompleted?.size &&
      !offlineDeleted?.size
    )
      return pages
    const ids = new Set(
      (pendingEdits ?? []).flatMap((edit) =>
        edit.type === "edit" ? [edit.payload.questId] : [],
      ),
    )
    // A queued completion moves to Done immediately. Its XP is confirmed on sync.
    const queuedDone =
      props.selectedDate === props.todayDate && offlineCompleted?.size
        ? (pages
            .find((page) => page.bucket === "active")
            ?.cards.filter(
              (card) =>
                offlineCompleted.has(card.id) && !offlineDeleted?.has(card.id),
            )
            .map((card) => ({ ...card, status: "completed" as const })) ?? [])
        : []
    return pages.map((page) => {
      if (page.bucket === "completed" && queuedDone.length) {
        const existing = new Set(page.cards.map((card) => card.id))
        const added = queuedDone.filter((card) => !existing.has(card.id))
        return {
          ...page,
          cards: [...added, ...page.cards],
          total: (page.total ?? page.cards.length) + added.length,
        }
      }
      if (page.bucket !== "active") return page
      const updates = applyOfflineClassifications(
        page.cards.filter((card) => ids.has(card.id)).map(homeQuestSnapshot),
        pendingEdits ?? [],
      )
      const byId = new Map(updates.map((task) => [task.id, task]))
      const cards = page.cards.flatMap((card) => {
        if (offlineCompleted?.has(card.id) || offlineDeleted?.has(card.id))
          return []
        const task = byId.get(card.id)
        if (!task) return [card]
        if (!normalizedQuery) {
          const start = formatZonedLocalInput(
            task.startAt,
            props.timezone,
          ).slice(0, 10)
          const end = formatZonedLocalInput(task.dueAt, props.timezone).slice(
            0,
            10,
          )
          const matches = start
            ? start <= props.selectedDate && (!end || end >= props.selectedDate)
            : (end || props.todayDate) === props.selectedDate
          if (!matches) return []
        }
        return [
          {
            ...card,
            ...task,
            ...formatTodaySchedule(task.startAt, task.dueAt, props.timezone),
          },
        ]
      })
      return {
        ...page,
        cards,
        total:
          (page.total ?? page.cards.length) -
          (page.cards.length - cards.length),
      }
    })
  }, [
    pages,
    pendingEdits,
    offlineCompleted,
    offlineDeleted,
    props.timezone,
    props.selectedDate,
    props.todayDate,
    normalizedQuery,
  ])

  const visiblePages = useMemo(() => {
    const seenTaskIds = new Set<string>()
    // Recurring series with an open or missed occurrence in view.
    const seenOpenSeriesIds = new Set<string>()

    return editedPages
      .filter((page) => page.bucket !== "deleted")
      .slice()
      .sort(
        (a, b) =>
          (homeBucketOrder[a.bucket] ?? 99) - (homeBucketOrder[b.bucket] ?? 99),
      )
      .map((page) => {
        const filtered = page.cards.filter((card) => {
          // Enforce strict mutual exclusivity: a task can only belong to one section
          if (seenTaskIds.has(card.id)) return false

          // Bucket-status integrity constraint: completed tasks cannot appear in missed or active
          if (page.bucket === "completed" && card.status !== "completed")
            return false
          if (page.bucket === "missed" && card.status === "completed")
            return false
          if (page.bucket === "active" && card.status === "completed")
            return false

          // A finished occurrence of a repeating task gives way to the next
          // occurrence of the same series. Unrelated tasks that merely share a
          // title are always shown.
          if (
            page.bucket === "completed" &&
            card.id !== props.focusedQuestId &&
            card.recurrenceSeriesId &&
            seenOpenSeriesIds.has(card.recurrenceSeriesId)
          ) {
            return false
          }

          const value = resolveClassification(card)
          const matchesType =
            filters.taskType === "any" ||
            (value.taskType === filters.taskType &&
              (filters.taskType !== "custom" ||
                value.customType === filters.customType))
          const matchesPriority =
            filters.priority === "any" || card.priority === filters.priority

          if (!matchesType || !matchesPriority) return false

          // Instant, 0ms in-memory filter: no delay on 1-2 letters
          if (!normalizedQuery) {
            seenTaskIds.add(card.id)
            if (
              card.recurrenceSeriesId &&
              (page.bucket === "active" || page.bucket === "missed")
            ) {
              seenOpenSeriesIds.add(card.recurrenceSeriesId)
            }
            return true
          }

          const matchesSearch =
            scoreCard(card, normalizedQuery, queryWords) >= 0
          if (matchesSearch) {
            seenTaskIds.add(card.id)
            if (
              card.recurrenceSeriesId &&
              (page.bucket === "active" || page.bucket === "missed")
            ) {
              seenOpenSeriesIds.add(card.recurrenceSeriesId)
            }
            return true
          }
          return false
        })

        // Dynamic sorting/ranking as user writes 1-2 or more letters
        if (normalizedQuery) {
          filtered.sort((a, b) => {
            const scoreA = scoreCard(a, normalizedQuery, queryWords)
            const scoreB = scoreCard(b, normalizedQuery, queryWords)
            if (scoreB !== scoreA) {
              return scoreB - scoreA
            }
            return 0
          })
        }

        return {
          ...page,
          cards: filtered,
        }
      })
  }, [
    editedPages,
    filters.taskType,
    filters.customType,
    filters.priority,
    normalizedQuery,
    props.focusedQuestId,
    queryWords,
  ])

  function countFor(
    bucket: HomeBucket,
    list: readonly HomePage[],
    useTotal: boolean,
  ) {
    const page = list.find((entry) => entry.bucket === bucket)
    return (useTotal ? page?.total : undefined) ?? page?.cards.length ?? 0
  }

  const summaryPages =
    !filtered &&
    (pendingEdits?.length || offlineCompleted?.size || offlineDeleted?.size)
      ? editedPages
      : props.initialPages
  const dayActive = summaryPages.find((page) => page.bucket === "active")

  return (
    <>
      <TodayHeader
        activeLabelId={props.activeLabelId}
        inbox={props.inbox}
        onDateNavigate={props.onDateNavigate}
        referenceNow={props.referenceNow}
        selectedDate={props.selectedDate}
        streak={props.streak}
        streakDetails={props.streakDetails}
        summary={
          props.loadingDay ? (
            <TodaySummarySkeleton />
          ) : (
            <TodaySummary
              activeCards={
                dayActive?.cards.filter((card) => !card.pinned) ?? []
              }
              activeCount={countFor("active", summaryPages, true)}
              completedCount={countFor("completed", summaryPages, true)}
              focusMs={
                props.history.find(
                  (day) => day.localDate === props.selectedDate,
                )?.totalMs ?? 0
              }
              historical={historical}
              missedCount={countFor("missed", summaryPages, true)}
              upcoming={props.selectedDate > props.todayDate}
            />
          )
        }
        todayDate={props.todayDate}
        timezone={props.timezone}
        userName={props.userName ?? ""}
        weekMarks={props.weekMarks}
      />
      {props.loadingDay ? (
        // Rows only for a day the week strip marks as having tasks; an empty
        // day shows just the summary, so the skeleton matches what arrives.
        props.weekMarks?.[props.selectedDate] ? (
          <TodayListsSkeleton />
        ) : null
      ) : (
        <>
          {props.selectedDate === props.todayDate && !finishedToday ? (
            <TodayPromo streak={props.streak} todayDate={props.todayDate} />
          ) : null}
          {/* One row: the lists, then a single search-and-filter toggle whose
          tray opens underneath. */}
          <div className="today-controls" hidden={freshDay}>
            <TodayStatusTabs
              counts={{
                active: countFor("active", visiblePages, resultsReady),
                completed: countFor("completed", visiblePages, resultsReady),
                missed: countFor("missed", visiblePages, resultsReady),
              }}
            />
            <TodayFilters
              activeLabelId={props.activeLabelId}
              facets={facets}
              filters={filters}
              labels={props.labels}
              onChange={changeFilters}
              selectedDate={props.selectedDate}
            />
          </div>
          <div
            aria-busy={pending && !normalizedQuery}
            className="home-task-lists"
          >
            {pending && !normalizedQuery ? (
              <p className="home-list-status" role="status">
                Updating tasks…
              </p>
            ) : null}
            {failedSearch === filters ? (
              <div role="alert" className="home-filter-empty">
                <p>Search could not finish. Results may be incomplete.</p>
                <button
                  type="button"
                  onClick={() => changeFilters({ ...filters })}
                >
                  Retry
                </button>
              </div>
            ) : (resultsReady || !normalizedQuery || offline?.isOffline) &&
              visiblePages.every((page) => page.cards.length === 0) &&
              (filters.taskType !== "any" ||
                filters.priority !== "any" ||
                Boolean(filters.search?.trim())) ? (
              <div className="home-filter-empty">
                <p>
                  {filters.search?.trim()
                    ? `No tasks matching \u201c${filters.search.trim()}\u201d.`
                    : "No tasks match this combination."}
                </p>
                <button
                  onClick={() =>
                    changeFilters({
                      ...filters,
                      customType: null,
                      taskType: "any",
                      priority: "any",
                      search: undefined,
                    })
                  }
                  type="button"
                >
                  Clear filters
                </button>
              </div>
            ) : null}
            {visiblePages.map((page) => (
              <div
                className="today-bucket"
                data-bucket={page.bucket}
                id={
                  page.bucket === "deleted"
                    ? undefined
                    : todayBucketElementId(page.bucket)
                }
                key={page.bucket}
              >
                {page.bucket === "active" &&
                !freshDay &&
                page.cards.length === 0 &&
                filters.taskType === "any" &&
                filters.priority === "any" &&
                !filters.search?.trim() ? (
                  <TodayCaughtUp
                    doneCount={
                      visiblePages.find((item) => item.bucket === "completed")
                        ?.cards.length ?? 0
                    }
                    historical={historical}
                    missedCount={
                      visiblePages.find((item) => item.bucket === "missed")
                        ?.cards.length ?? 0
                    }
                  />
                ) : null}
                <TodayTasks
                  bucket={page.bucket}
                  empty={false}
                  focusedQuestId={props.focusedQuestId}
                  historical={historical}
                  onClassified={classified}
                  onCreateTask={() => newTask?.open()}
                  referenceNow={props.referenceNow}
                  selectedDate={props.selectedDate}
                  sections={
                    page.cards.length
                      ? [
                          {
                            title: homeBucketTitles[page.bucket],
                            cards: page.cards,
                          },
                        ]
                      : []
                  }
                  timezone={props.timezone}
                />
                {page.hasMore ? (
                  <button
                    className="home-show-more"
                    disabled={
                      !resultsReady || pending || Boolean(offline?.isOffline)
                    }
                    onClick={() => more(page.bucket)}
                    type="button"
                  >
                    {loadingBucket === page.bucket
                      ? "Loading…"
                      : `Show more ${homeBucketTitles[page.bucket].toLowerCase()}`}
                  </button>
                ) : null}
              </div>
            ))}
          </div>
          {props.selectedDate === props.todayDate && props.deletedToday ? (
            <TrashRow count={props.deletedToday} />
          ) : null}
        </>
      )}
      <TodayFocusCard
        history={props.history}
        selectedDate={props.selectedDate}
        todayDate={props.todayDate}
      />
    </>
  )
}

/**
 * Trash, only when there is something in it to restore: tasks deleted today
 * can be restored until midnight, so the row shows under today's lists and
 * goes once Trash has nothing left from today.
 */
function TrashRow({ count }: Readonly<{ count: number }>) {
  return (
    <Link className="today-trash-row" href="/trash">
      <Trash2 aria-hidden="true" className="today-trash-row__icon" />
      <span className="today-trash-row__text">
        Deleted today <span className="today-trash-row__count">· {count}</span>
      </span>
      <span className="today-trash-row__action">
        Restore
        <ChevronRight aria-hidden="true" />
      </span>
    </Link>
  )
}
