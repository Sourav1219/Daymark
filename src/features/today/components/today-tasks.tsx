"use client"

import { calculateQuestXp } from "@/features/progression/domain/progression"

import {
  createContext,
  type ReactNode,
  use,
  useContext,
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
} from "react"
import { DeliveryContext } from "@/components/shell/new-task-provider"
import type { Route } from "next"
import Link from "next/link"
import { useOptionalOffline } from "@/features/offline/components/offline-provider"
import { homeQuestSnapshot } from "@/features/today/domain/home-snapshot"
import { useRouter } from "next/navigation"
import { flushSync } from "react-dom"
import {
  CalendarDays,
  CalendarCheck2,
  Check,
  ChevronDown,
  Circle,
  CircleX,
  Clock3,
  Flame,
  History,
  MessageSquareText,
  Plus,
  Star,
  Trash2,
  Undo2,
  Zap,
  type LucideIcon,
} from "lucide-react"
import { toast } from "sonner"

import {
  completeQuestAction,
  restoreQuestAction,
  softDeleteQuestAction,
} from "@/features/quests/application/actions"
import {
  TaskRescheduledPopup,
  type RestoredTaskNotice,
} from "@/features/quests/components/task-restored-popup"
import { type CompletedTaskNotice } from "@/features/quests/components/task-completed-popup"
import { useTaskCompletionCelebration } from "@/features/quests/components/task-completion-celebration-provider"
import type { QuestPriority } from "@/features/quests/domain/types"
import {
  focusTodayTaskEvent,
  taskCompletionUndoEvent,
  type TaskCompletionUndoEventDetail,
  todayTaskElementId,
} from "@/features/quests/domain/quest-links"
import type {
  HomeBucket,
  TodayCard,
  TodaySection,
} from "@/features/today/types"
import { triggerHaptic } from "@/lib/platform/platform-bridge"

const priorityIcon: Record<QuestPriority, LucideIcon> = {
  critical: Flame,
  high: Zap,
  low: Circle,
  medium: Star,
}
import { TaskClassificationControl } from "./task-classification-control"
import {
  finishCompletionMotion,
  returnCompletedTask,
} from "./completion-motion"
import {
  captureFold,
  TaskTrashNotice,
  unfoldRestoredTask,
  type TodayDeletion,
} from "./task-trash-notice"
import { EditTaskSheet, type TaskEdit } from "./edit-task-sheet"
import { HomeDeletedRows } from "./home-deleted-rows"
import { RestoreQuestScheduleDialog } from "@/features/quests/components/restore-quest-schedule-dialog"
import {
  formatTaskTypeLabel,
  type TaskClassification,
} from "@/features/quests/domain/classification"

/**
 * The start of a task's slot for the timeline's time column, split so it
 * fits a narrow column: "6:30 PM – 8:30 PM" → "6:30" / "PM".
 */
export function timelineTime(label: string): {
  end?: string
  main: string
  sub?: string
} {
  if (label === "Anytime") return { main: "Any", sub: "time" }
  const [rawStart, rawEnd] = label
    .replace(/^(Due|Starts)\s+/u, "")
    .split("–")
    .map((part) => part.trim())
  if (!rawStart) return { main: label }
  const match = rawStart.match(/^(\d{1,2}:\d{2})\s*([AaPp][Mm])?$/u)
  const end = rawEnd ? rawEnd.replace(/\s*([AaPp][Mm])$/u, "") : undefined
  if (!match?.[1]) return { main: rawStart, ...(end ? { end } : {}) }
  return {
    main: match[1],
    ...(match[2] ? { sub: match[2].toUpperCase() } : {}),
    ...(end ? { end } : {}),
  }
}

type ClassificationHandler = (
  id: string,
  value: TaskClassification,
  version: number,
  priority?: QuestPriority,
) => void
const TodayTaskContext = createContext<{
  timezone: string
  selectedDate?: string | undefined
  onClassified?: ClassificationHandler | undefined
  onEdit?: (edit: TaskEdit) => void
  onRescheduled?: ((task: RestoredTaskNotice) => void) | undefined
}>({ timezone: "UTC" })

type TodayTasksProps = Readonly<{
  bucket?: HomeBucket
  timezone?: string
  onClassified?: ClassificationHandler | undefined
  /** Opens task creation in place; without it the empty state links to Tasks. */
  onCreateTask?: (() => void) | undefined
  empty: boolean
  focusedQuestId?: string | undefined
  historical?: boolean
  referenceNow?: string
  selectedDate?: string
  sections: readonly TodaySection[]
}>

export function TodayTasks({
  bucket,
  timezone = "UTC",
  onClassified,
  onCreateTask,
  empty,
  focusedQuestId,
  historical = false,
  referenceNow,
  selectedDate,
  sections,
}: TodayTasksProps) {
  const [editing, setEditing] = useState<TaskEdit | null>(null)
  const showCompletion = useTaskCompletionCelebration()
  // Only a collapsed Missed section needs delivery state for its layout.
  const addedId = sections.some(
    (section) =>
      section.title === "Missed" && section.cards.length > missedPreviewCount,
  )
    ? use(DeliveryContext)?.id
    : undefined
  const router = useRouter()
  const lastFocusedQuestId = useRef<string | null>(null)
  const glowTimer = useRef<number | null>(null)
  const [deletedTask, setDeletedTask] = useState<TodayDeletion | null>(null)
  const dismissDeletion = useCallback((task: TodayDeletion) => {
    setDeletedTask((current) => (current === task ? null : current))
  }, [])
  const restoreId = useRef<string | null>(null)
  const pendingReturn = useRef<{
    detail: TaskCompletionUndoEventDetail
    confirmedAt: number
  } | null>(null)
  const [rescheduledTask, setRescheduledTask] =
    useState<RestoredTaskNotice | null>(null)
  const [optimisticallyDeletedIds, setOptimisticallyDeletedIds] = useState<
    ReadonlySet<string>
  >(() => new Set())
  const [optimisticallyReopened, setOptimisticallyReopened] = useState<
    ReadonlyMap<string, number | null>
  >(() => new Map())
  const [glowingQuestId, setGlowingQuestId] = useState<string | null>(null)
  const [missedExpanded, setMissedExpanded] = useState(false)
  const [now, setNow] = useState(() =>
    referenceNow ? new Date(referenceNow).getTime() : Date.now(),
  )
  const visibleSections = useMemo(() => {
    // An Undo only overrides snapshots older than the reopen mutation.
    // A later completion of the same task must stay in Done.
    function needsReopen(card: TodayCard) {
      const version = optimisticallyReopened.get(card.id)
      return (
        version === null || (version !== undefined && version > card.version)
      )
    }
    function reopen(card: TodayCard): TodayCard {
      return {
        ...card,
        completedAt: null,
        status: "open",
        version: optimisticallyReopened.get(card.id) ?? card.version + 1,
      }
    }
    const reopenedCards = sections.flatMap((section) =>
      section.cards
        .filter(
          (card) =>
            card.status === "completed" &&
            needsReopen(card) &&
            !optimisticallyDeletedIds.has(card.id),
        )
        .map(reopen),
    )
    const hasActiveSection = sections.some(
      (section) => section.title === "My tasks",
    )
    const preparedSections = sections.map((section) => {
      const completedSection =
        section.title === "Completed today" || section.title === "Completed"
      const cards = section.cards
        .filter(
          (card) =>
            !optimisticallyDeletedIds.has(card.id) &&
            !(completedSection && needsReopen(card)),
        )
        .map((card) => (needsReopen(card) ? reopen(card) : card))

      return {
        ...section,
        cards: [
          ...cards,
          ...(section.title === "My tasks" ? reopenedCards : []),
        ],
      }
    })

    // Home renders separate lists. Never mount a second Upcoming list
    // under Done while waiting for the restored task's actual position.
    if (!bucket && !hasActiveSection && reopenedCards.length > 0) {
      preparedSections.unshift({ cards: reopenedCards, title: "My tasks" })
    }

    return preparedSections.filter((section) => section.cards.length > 0)
  }, [bucket, optimisticallyDeletedIds, optimisticallyReopened, sections])

  const isEffectivelyEmpty = useMemo(() => {
    if (empty) return true
    const hasMyTasksSection = sections.some((s) => s.title === "My tasks")
    const hasVisibleActiveCards = visibleSections.some(
      (s) => s.title === "My tasks" && s.cards.length > 0,
    )
    return hasMyTasksSection && !hasVisibleActiveCards
  }, [empty, sections, visibleSections])
  const nextDeadline = useMemo(() => {
    const upcoming = visibleSections
      .flatMap(({ cards }) => cards)
      .filter(({ status }) => status === "open")
      .map(({ dueAt }) => (dueAt ? new Date(dueAt).getTime() : Number.NaN))
      .filter((deadline) => Number.isFinite(deadline) && deadline >= now)

    return upcoming.length > 0 ? Math.min(...upcoming) : null
  }, [now, visibleSections])
  const selectedDateLabel = selectedDate
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      }).format(new Date(`${selectedDate}T12:00:00Z`))
    : null

  const beginTaskGlow = useCallback((questId: string) => {
    if (glowTimer.current !== null) window.clearTimeout(glowTimer.current)
    setGlowingQuestId(questId)
    glowTimer.current = window.setTimeout(() => {
      setGlowingQuestId((current) => (current === questId ? null : current))
      glowTimer.current = null
    }, 1_000)
  }, [])

  useEffect(() => {
    function handleCompletionUndo(event: Event) {
      const detail = (event as CustomEvent<TaskCompletionUndoEventDetail>)
        .detail
      if (!detail?.questId) return

      setOptimisticallyReopened((current) => {
        const next = new Map(current)
        if (detail.phase === "failed") {
          next.delete(detail.questId)
        } else {
          next.set(detail.questId, detail.version ?? null)
        }
        return next
      })

      if (bucket === "active" || bucket === "missed") {
        pendingReturn.current =
          detail.phase === "confirmed"
            ? { detail, confirmedAt: performance.now() }
            : null
      } else if (!bucket && detail.phase === "started") {
        beginTaskGlow(detail.questId)
      }
    }

    window.addEventListener(taskCompletionUndoEvent, handleCompletionUndo)
    return () => {
      pendingReturn.current = null
      window.removeEventListener(taskCompletionUndoEvent, handleCompletionUndo)
    }
  }, [beginTaskGlow, bucket, selectedDate])

  useLayoutEffect(() => {
    if (!pendingReturn.current) return
    const { detail: undo, confirmedAt } = pendingReturn.current
    // Don't replay the return when filters change or the task becomes missed later.
    if (performance.now() - confirmedAt > 2300) {
      pendingReturn.current = null
      return
    }
    const restored = sections.some((section) =>
      section.cards.some(
        (card) => card.id === undo.questId && card.version === undo.version,
      ),
    )
    if (!restored) return
    pendingReturn.current = null
    const card = document.getElementById(todayTaskElementId(undo.questId))
    if (card) returnCompletedTask(card)
  }, [sections, optimisticallyReopened])

  useEffect(() => {
    function handleFocusRequest(event: Event) {
      const questId = (event as CustomEvent<unknown>).detail
      if (typeof questId === "string") beginTaskGlow(questId)
    }

    window.addEventListener(focusTodayTaskEvent, handleFocusRequest)
    return () => {
      window.removeEventListener(focusTodayTaskEvent, handleFocusRequest)
      if (glowTimer.current !== null) window.clearTimeout(glowTimer.current)
    }
  }, [beginTaskGlow])

  useEffect(() => {
    if (nextDeadline === null) return

    const maximumDelay = 2_147_000_000
    const delay = Math.min(Math.max(nextDeadline - now + 150, 0), maximumDelay)
    const timeout = window.setTimeout(() => {
      setNow(Date.now())
      if (Date.now() >= nextDeadline) router.refresh()
    }, delay)

    return () => window.clearTimeout(timeout)
  }, [nextDeadline, now, router])

  useEffect(() => {
    if (!focusedQuestId) {
      lastFocusedQuestId.current = null
      return
    }
    if (lastFocusedQuestId.current === focusedQuestId) {
      return
    }
    const task = document.getElementById(todayTaskElementId(focusedQuestId))
    if (!task) return
    // The delivery already positions the new task. Don't also scroll to
    // it as a deep link, even once the delivery animation ends.
    if (task.closest("[data-delivering], [data-created]")) {
      lastFocusedQuestId.current = focusedQuestId
      return
    }

    const frame = window.requestAnimationFrame(() => {
      const activeElement = document.activeElement
      const isEditing =
        activeElement instanceof HTMLInputElement ||
        activeElement instanceof HTMLTextAreaElement ||
        (activeElement instanceof HTMLElement &&
          activeElement.isContentEditable)
      // Preserve deliberate input focus inside the current Today view. An
      // input left behind by the previous route must not prevent a requested
      // task from receiving focus after navigation.
      if (isEditing && activeElement.closest(".today-page")) return

      lastFocusedQuestId.current = focusedQuestId
      beginTaskGlow(focusedQuestId)
      const reducedMotion =
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
      task.scrollIntoView?.({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "center",
      })
      task.focus({ preventScroll: true })
    })

    return () => window.cancelAnimationFrame(frame)
  }, [beginTaskGlow, focusedQuestId, visibleSections])

  const deleteStarted = useCallback((task: TodayDeletion) => {
    setOptimisticallyDeletedIds((current) => {
      const next = new Set(current)
      next.add(task.id)
      return next
    })
    setDeletedTask(task)
  }, [])

  useLayoutEffect(() => {
    if (!restoreId.current) return
    const card = document.getElementById(todayTaskElementId(restoreId.current))
    if (!card) return
    restoreId.current = null
    unfoldRestoredTask(card)
  }, [visibleSections])

  const rollbackDelete = useCallback((questId: string, restored = false) => {
    if (restored) restoreId.current = questId
    setOptimisticallyDeletedIds((current) => {
      const next = new Set(current)
      next.delete(questId)
      return next
    })
    if (!restored)
      setDeletedTask((current) => (current?.id === questId ? null : current))
  }, [])

  /** A long Missed list shows its most recent few first. A task someone
   * was sent to (by link or focus) always shows, so the list opens up. */
  function showAllMissed(section: TodaySection) {
    return (
      missedExpanded ||
      section.cards
        .slice(missedPreviewCount)
        .some(
          (card) =>
            card.id === focusedQuestId ||
            card.id === glowingQuestId ||
            card.id === addedId,
        )
    )
  }

  function visibleCards(section: TodaySection) {
    return section.title === "Missed" && !showAllMissed(section)
      ? section.cards.slice(0, missedPreviewCount)
      : section.cards
  }

  return (
    <TodayTaskContext.Provider
      value={{
        onClassified,
        onRescheduled: setRescheduledTask,
        onEdit: setEditing,
        selectedDate,
        timezone,
      }}
    >
      {editing && (
        <EditTaskSheet
          edit={editing}
          timezone={timezone}
          onClose={() => setEditing(null)}
        />
      )}
      {rescheduledTask ? (
        <TaskRescheduledPopup
          onDismiss={() => setRescheduledTask(null)}
          task={rescheduledTask}
        />
      ) : null}
      {deletedTask ? (
        <TaskTrashNotice
          key={deletedTask.id}
          task={deletedTask}
          onDismiss={dismissDeletion}
        />
      ) : null}
      {isEffectivelyEmpty ? (
        <section className="today-empty" data-historical={historical}>
          <span aria-hidden="true" className="today-empty__visual">
            <CalendarCheck2 />
            <span />
          </span>
          <div className="today-empty__copy">
            <span className="today-empty__eyebrow">
              {historical ? "Daily archive" : "Your day is clear"}
            </span>
            <h2>
              {historical
                ? "No recorded activity on this date."
                : "No active tasks for this date."}
            </h2>
            <p>
              {historical
                ? selectedDateLabel
                  ? `Tasks completed or missed on ${selectedDateLabel} will appear here.`
                  : "Completed or missed tasks for this date will appear here."
                : "Start with one focused task and give your day a clear direction."}
            </p>
          </div>
          {!historical &&
            (onCreateTask ? (
              <button
                className="today-empty__create"
                onClick={onCreateTask}
                type="button"
              >
                <Plus aria-hidden="true" />
                Create task
              </button>
            ) : (
              <Link className="today-empty__create" href="/today#new-task">
                <Plus aria-hidden="true" />
                Create task
              </Link>
            ))}
          {!historical ? (
            <div className="today-empty__history">
              <History aria-hidden="true" />
              <p>
                Completed tasks and recent history stay just below your active
                work.
              </p>
            </div>
          ) : null}
        </section>
      ) : null}
      {visibleSections
        .slice()
        .sort((a, b) => {
          const order: Record<string, number> = {
            "My tasks": 0,
            Missed: 1,
            Completed: 2,
            "Completed today": 2,
          }
          return (order[a.title] ?? 99) - (order[b.title] ?? 99)
        })
        .map((section) => {
          if (section.title === "Recently deleted")
            return (
              <HomeDeletedRows
                key={section.title}
                cards={section.cards}
                timezone={timezone}
                referenceNow={referenceNow ?? new Date(now).toISOString()}
              />
            )
          const isCompletedSection =
            section.title === "Completed today" || section.title === "Completed"

          return isCompletedSection ? (
            <TodayCompletedSection
              focusedQuestId={focusedQuestId}
              glowingQuestId={glowingQuestId}
              historical={historical}
              key={section.title}
              now={now}
              onCompleted={showCompletion}
              onDeleteRollback={rollbackDelete}
              onDeleteStarted={deleteStarted}
              section={section}
            />
          ) : (
            <section
              className={`today-section ${
                section.title === "Missed" ? "today-section--missed" : ""
              }`}
              data-primary={section.title === "My tasks"}
              key={section.title}
            >
              <div className="today-section__heading">
                <div>
                  {section.title === "My tasks" ? (
                    <small>Personal schedule</small>
                  ) : null}
                  <h2 className="today-section__title">{section.title}</h2>
                </div>
                <span>
                  {section.cards.length}{" "}
                  {section.cards.length === 1 ? "task" : "tasks"}
                </span>
              </div>
              <div className="today-section__cards today-timeline">
                {visibleCards(section).map((card, index) => {
                  const time = timelineTime(card.timeLabel)
                  const isNext =
                    section.title === "My tasks" && index === 0 && !historical
                  return (
                    <TimelineRow
                      id={card.id}
                      isNext={isNext}
                      key={`${card.id}:${card.status}:${
                        optimisticallyReopened.get(card.id) === null
                          ? "reopening"
                          : "ready"
                      }`}
                    >
                      <span aria-hidden="true" className="today-timeline__time">
                        <strong>{time.main}</strong>
                        {time.sub ? <small>{time.sub}</small> : null}
                        {time.end ? (
                          <small className="today-timeline__end">
                            to {time.end}
                          </small>
                        ) : null}
                        {isNext ? (
                          <span className="today-timeline__next">Next</span>
                        ) : null}
                      </span>
                      <span
                        aria-hidden="true"
                        className="today-timeline__node"
                      />
                      <TodayTaskCard
                        card={card}
                        focused={card.id === focusedQuestId}
                        glowing={card.id === glowingQuestId}
                        historical={historical}
                        now={now}
                        onCompleted={showCompletion}
                        onDeleteRollback={rollbackDelete}
                        onDeleteStarted={deleteStarted}
                        reopening={optimisticallyReopened.get(card.id) === null}
                      />
                    </TimelineRow>
                  )
                })}
              </div>
              {section.title === "Missed" &&
              section.cards.length > missedPreviewCount ? (
                <button
                  aria-expanded={showAllMissed(section)}
                  className="today-section__more"
                  onClick={() => setMissedExpanded((open) => !open)}
                  type="button"
                >
                  {showAllMissed(section)
                    ? "Show fewer"
                    : `Show ${section.cards.length - missedPreviewCount} more`}
                </button>
              ) : null}
            </section>
          )
        })}
    </TodayTaskContext.Provider>
  )
}

function TimelineRow({
  children,
  id,
  isNext,
}: Readonly<{ children: ReactNode; id: string; isNext: boolean }>) {
  const delivery = use(DeliveryContext)
  const phase = delivery?.id === id ? delivery.phase : undefined
  return (
    <div
      className="today-timeline__row"
      data-delivering={phase === "waiting" || undefined}
      data-created={phase === "landed" || undefined}
      data-next={isNext || undefined}
    >
      {children}
    </div>
  )
}

function TodayCompletedSection({
  focusedQuestId,
  glowingQuestId,
  historical,
  now,
  onCompleted,
  onDeleteRollback,
  onDeleteStarted,
  section,
}: Readonly<{
  focusedQuestId?: string | undefined
  glowingQuestId: string | null
  historical: boolean
  now: number
  onCompleted: (task: CompletedTaskNotice) => void
  onDeleteRollback: (questId: string, restored?: boolean) => void
  onDeleteStarted: (task: TodayDeletion) => void
  section: TodaySection
}>) {
  const [collapsed, setCollapsed] = useState(false)
  const { selectedDate, timezone } = useContext(TodayTaskContext)
  const completionDate = (card: TodayCard) =>
    card.completedAt
      ? new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: timezone,
        }).format(new Date(card.completedAt))
      : null
  const completionDay = (card: TodayCard) =>
    card.completedAt
      ? new Intl.DateTimeFormat("en-CA", {
          day: "2-digit",
          month: "2-digit",
          timeZone: timezone,
          year: "numeric",
        }).format(new Date(card.completedAt))
      : null
  // Dates only help when some tasks were finished on another day.
  const showDates = section.cards.some((card) => {
    const day = completionDay(card)
    return Boolean(day && selectedDate && day !== selectedDate)
  })

  return (
    <section
      className="today-section today-section--completed"
      data-collapsed={collapsed}
    >
      <div className="today-section__heading">
        <div className="today-section__heading-title-group">
          <h2 className="today-section__title">Done</h2>
        </div>
        <button
          aria-expanded={!collapsed}
          aria-label={`${collapsed ? "Show" : "Hide"} done tasks`}
          className="today-section__collapse"
          onClick={() => setCollapsed((prev) => !prev)}
          type="button"
        >
          {collapsed ? "Show" : "Hide"}
          <ChevronDown
            aria-hidden="true"
            className={`today-section__chevron ${
              collapsed ? "today-section__chevron--collapsed" : ""
            }`}
          />
        </button>
      </div>
      {!collapsed ? (
        <div className="today-section__cards today-timeline">
          {section.cards.map((card, index) => {
            const time = timelineTime(card.timeLabel)
            return (
              <Fragment key={card.id}>
                {showDates &&
                completionDate(card) &&
                (index === 0 ||
                  completionDate(section.cards[index - 1]!) !==
                    completionDate(card)) ? (
                  <h3 className="home-history-date">{completionDate(card)}</h3>
                ) : null}
                <div className="today-timeline__row" data-done="true">
                  <span aria-hidden="true" className="today-timeline__time">
                    <strong>{time.main}</strong>
                    {time.sub ? <small>{time.sub}</small> : null}
                    {time.end ? (
                      <small className="today-timeline__end">
                        to {time.end}
                      </small>
                    ) : null}
                  </span>
                  <span aria-hidden="true" className="today-timeline__node" />
                  <TodayTaskCard
                    card={card}
                    focused={card.id === focusedQuestId}
                    glowing={card.id === glowingQuestId}
                    historical={historical}
                    key={`${card.id}:${card.status}`}
                    now={now}
                    onCompleted={onCompleted}
                    onDeleteRollback={onDeleteRollback}
                    onDeleteStarted={onDeleteStarted}
                  />
                </div>
              </Fragment>
            )
          })}
        </div>
      ) : null}
    </section>
  )
}

const SWIPE_REVEAL_WIDTH = 60 // 48px circle, 8px gap and 4px outer inset

/** Missed tasks shown before "Show N more". */
const missedPreviewCount = 3

function applyCardSnapTransform(
  element: HTMLElement | null,
  translateX: number,
) {
  if (!element) return
  element.removeAttribute("data-dragging")
  element.style.transform =
    translateX === 0
      ? "translate3d(0, 0, 0)"
      : `translate3d(${translateX}px, 0, 0)`
}

function clearCardTransform(element: HTMLElement | null) {
  if (!element) return
  element.removeAttribute("data-dragging")
  element.style.transform = ""
}

function TodayTaskCard({
  card,
  focused,
  glowing,
  historical,
  now,
  onCompleted,
  onDeleteRollback,
  onDeleteStarted,
  reopening = false,
}: Readonly<{
  card: TodayCard
  focused: boolean
  glowing: boolean
  historical: boolean
  now: number
  onCompleted: (task: CompletedTaskNotice) => void
  onDeleteRollback: (questId: string, restored?: boolean) => void
  onDeleteStarted: (task: TodayDeletion) => void
  reopening?: boolean | undefined
}>) {
  const { selectedDate, timezone, onClassified, onRescheduled, onEdit } =
    useContext(TodayTaskContext)
  const [pending, startTransition] = useTransition()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const offline = useOptionalOffline()
  const [done, setDone] = useState(false)
  const [isDiscarding, setIsDiscarding] = useState(false)
  const router = useRouter()
  const Icon = priorityIcon[card.priority]
  const dueTime = card.dueAt ? new Date(card.dueAt).getTime() : null
  const completed = card.status === "completed"
  const missed =
    card.status === "failed" ||
    (card.status === "open" && dueTime !== null && dueTime < now)
  const hasDescription = Boolean(card.description?.trim())

  const cardDateKey = card.dueAt
    ? new Intl.DateTimeFormat("en-CA", {
        day: "2-digit",
        month: "2-digit",
        timeZone: timezone,
        year: "numeric",
      }).format(new Date(card.dueAt))
    : card.startAt
      ? new Intl.DateTimeFormat("en-CA", {
          day: "2-digit",
          month: "2-digit",
          timeZone: timezone,
          year: "numeric",
        }).format(new Date(card.startAt))
      : null

  const isMultiDayRange =
    card.dateLabel?.includes("→") || card.dateLabel?.includes("–")

  // In a single-day view, repeating the date on every item adds redundant noise.
  // Omit the date badge when it matches the selected date, while preserving multi-day ranges.
  const isRedundantDate =
    Boolean(selectedDate) && cardDateKey === selectedDate && !isMultiDayRange

  const showDateBadge = !isRedundantDate && Boolean(card.dateLabel)

  function complete() {
    if (pending || done) {
      return
    }

    triggerHaptic("success")
    const tappedAt = performance.now()
    setDone(true)
    startTransition(async () => {
      let result
      try {
        if (offline && (offline.isOffline || !navigator.onLine)) {
          await offline.queueCompletion(homeQuestSnapshot(card))
          toast.success("Task completion queued for reconnection")
          return
        }
        result = await completeQuestAction({
          expectedVersion: card.version,
          questId: card.id,
        })
      } catch {
        setDone(false)
        toast.error("Could not confirm completion. Refresh and try again.")
        return
      }

      if (result.ok) {
        // Keep the action's revalidated Today view in this transition until
        // the spark lands. A second refresh would delay the progress count.
        await finishCompletionMotion(cardElementRef.current, tappedAt)
        const progression = result.data.progression
        onCompleted({
          caughtUpCount: progression?.caughtUpCount,
          currentStreak: progression?.currentStreak,
          id: result.data.id,
          personalBest: progression?.personalBest,
          streakIncreased: progression?.streakIncreased,
          title: card.title,
          timezone: progression?.timezone,
          version: result.data.version,
          baseXp: calculateQuestXp(card.priority),
          xpEarned: progression?.xpDelta ?? 0,
        })

        if (focused) {
          const nextUrl = new URL(window.location.href)
          nextUrl.searchParams.delete("task")
          router.replace(
            `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}` as Route,
            { scroll: false },
          )
        }
      } else {
        setDone(false)
        toast.error(result.error.message)
      }
    })
  }

  function moveTaskToTrash(target: HTMLElement | null) {
    if (isDiscarding) return
    triggerHaptic("heavy")

    if (offline && (offline.isOffline || !navigator.onLine)) {
      setIsDiscarding(true)
      void offline
        .queueTransition(homeQuestSnapshot(card), "delete")
        .then(() => {
          toast.success("Task deletion queued for reconnection")
        })
        .catch(() => {
          setIsDiscarding(false)
          toast.error(
            "Couldn't queue deletion. Unlock offline data and try again.",
          )
        })
      return
    }

    const fold = captureFold(cardElementRef.current, target)
    clearCardTransform(cardElementRef.current)

    // Undo needs the version returned by this exact delete, even on a fast tap.
    const deletion = softDeleteQuestAction({
      expectedVersion: card.version,
      questId: card.id,
    })

    async function undo() {
      try {
        const deleted = await deletion
        if (!deleted.ok) return false
        const restored = await restoreQuestAction({
          questId: card.id,
          expectedVersion: deleted.data.version,
        })
        if (!restored.ok) {
          toast.error(restored.error.message)
          return false
        }
        onDeleteRollback(card.id, true)
        router.refresh()
        return true
      } catch {
        toast.error("Unable to undo. You can restore the task from Trash.")
        return false
      }
    }

    // Remove the card/empty section and open the trash confirmation in the
    // click frame. The network mutation then confirms or rolls this back.
    flushSync(() => {
      setIsDiscarding(true)
      onDeleteStarted({
        id: card.id,
        kind: missed ? "missed" : "cancelled",
        title: card.title,
        restore: undo,
        fold,
      })
    })

    void (async () => {
      try {
        const result = await deletion

        if (!result.ok) {
          onDeleteRollback(card.id)
          toast.error(result.error.message)
          return
        }

        if (typeof window !== "undefined") {
          const nextUrl = new URL(window.location.href)
          if (focused || nextUrl.searchParams.get("task") === card.id) {
            nextUrl.searchParams.delete("task")
            router.replace(
              `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}` as Route,
              { scroll: false },
            )
          }
        }
        router.refresh()
      } catch {
        onDeleteRollback(card.id)
        toast.error("The task could not be moved to Trash. Refresh and retry.")
      }
    })()
  }

  const canSwipeToDelete =
    !completed &&
    !done &&
    !missed &&
    !historical &&
    !reopening &&
    !isDiscarding &&
    !detailsOpen

  const editable = canSwipeToDelete && !pending && card.status === "open"
  const shellElementRef = useRef<HTMLDivElement | null>(null)
  const cardElementRef = useRef<HTMLElement | null>(null)
  const [isSwipedOpen, setIsSwipedOpen] = useState(false)

  const drag = useRef<{
    id: number
    x: number
    y: number
    origin: number
    offset: number
    horizontal: boolean
  } | null>(null)
  const actionRef = useRef<HTMLDivElement>(null)
  const wasDragged = useRef(false)

  function handlePointerDown(e: React.PointerEvent<HTMLElement>) {
    // A new press is intentional, even if the previous drag emitted no click.
    wasDragged.current = false
    if (
      !canSwipeToDelete ||
      e.button !== 0 ||
      (e.pointerType === "touch" && !e.isPrimary) ||
      (e.target as Element).closest(
        "button:not(.today-card__title), a, input, select, textarea, [data-slot='checkbox']",
      )
    )
      return
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      origin: isSwipedOpen ? -SWIPE_REVEAL_WIDTH : 0,
      offset: 0,
      horizontal: false,
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLElement>) {
    const current = drag.current
    if (!current || current.id !== e.pointerId || !canSwipeToDelete) return
    const dx = e.clientX - current.x
    if (!current.horizontal) {
      const dy = e.clientY - current.y
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 5) return
      if (Math.abs(dy) >= Math.abs(dx)) {
        drag.current = null
        return
      }

      // Pick up a settling card where it is, even if the swipe reverses.
      const card = e.currentTarget
      const transform = getComputedStyle(card).transform
      if (
        transform &&
        transform !== "none" &&
        typeof DOMMatrixReadOnly !== "undefined"
      ) {
        current.origin = new DOMMatrixReadOnly(transform).m41
      }
      current.horizontal = true
      wasDragged.current = true
      card.setPointerCapture?.(e.pointerId)
      card.dataset.dragging = "true"
      shellElementRef.current?.setAttribute("data-dragging", "true")
    }

    // Limit overshoot so a long swipe only needs a small correction.
    const target = current.origin + dx
    const bounded = Math.max(-SWIPE_REVEAL_WIDTH, Math.min(0, target))
    const excess = target - bounded
    current.offset = bounded + excess / (1 + Math.abs(excess) / 3)
    // Write both transforms in the same pointer event. A queued frame can
    // otherwise trail the finger or lose the last movement before release.
    e.currentTarget.style.transform = `translate3d(${current.offset}px,0,0)`
    actionRef.current?.style.setProperty(
      "--reveal",
      String(Math.min(1, Math.max(0, -current.offset / SWIPE_REVEAL_WIDTH))),
    )
  }

  function handlePointerEnd(e: React.PointerEvent<HTMLElement>) {
    const current = drag.current
    if (!current || current.id !== e.pointerId) return
    // Transferring implicit touch capture from the title to the card also
    // bubbles a lost-capture event from that child.
    if (e.type === "lostpointercapture" && e.target !== e.currentTarget) return
    drag.current = null
    if (!current.horizontal) return
    shellElementRef.current?.removeAttribute("data-dragging")
    actionRef.current?.style.removeProperty("--reveal")
    const open =
      e.type === "pointerup"
        ? -current.offset > SWIPE_REVEAL_WIDTH * (isSwipedOpen ? 0.57 : 0.43)
        : isSwipedOpen
    applyCardSnapTransform(
      cardElementRef.current,
      open ? -SWIPE_REVEAL_WIDTH : 0,
    )
    setIsSwipedOpen(open)
  }

  function ignoreSwipeClick(e: React.MouseEvent<HTMLElement>) {
    if (!wasDragged.current || e.detail === 0) return
    wasDragged.current = false
    e.preventDefault()
    e.stopPropagation()
  }

  const handleCardClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (isSwipedOpen) {
        e.preventDefault()
        e.stopPropagation()
        setIsSwipedOpen(false)
        applyCardSnapTransform(cardElementRef.current, 0)
        return
      }
      const target = e.target as Element
      if (
        editable &&
        e.currentTarget.contains(target) &&
        !target.closest(
          "button, a, input, select, textarea, .task-classification, [role='dialog']",
        )
      ) {
        onEdit?.({ card, scheduleOnly: false })
      }
    },
    [isSwipedOpen, editable, onEdit, card],
  )

  useEffect(() => {
    if (!isSwipedOpen) return

    function handleOutsidePointerDown(e: PointerEvent | MouseEvent) {
      const cardEl = cardElementRef.current
      if (
        cardEl &&
        !cardEl.closest(".today-card-shell")?.contains(e.target as Node)
      ) {
        setIsSwipedOpen(false)
        applyCardSnapTransform(cardEl, 0)
      }
    }

    function handleEscape(e: KeyboardEvent) {
      if (e.key !== "Escape") return
      setIsSwipedOpen(false)
      applyCardSnapTransform(cardElementRef.current, 0)
    }
    window.addEventListener("keydown", handleEscape)
    window.addEventListener("pointerdown", handleOutsidePointerDown)
    return () => {
      window.removeEventListener("keydown", handleEscape)
      window.removeEventListener("pointerdown", handleOutsidePointerDown)
    }
  }, [isSwipedOpen])

  return (
    <div
      ref={shellElementRef}
      className="today-card-shell"
      data-details-open={detailsOpen}
      data-discarding={isDiscarding}
      data-flippable={hasDescription}
      data-swiped={isSwipedOpen}
    >
      {canSwipeToDelete ? (
        <div
          ref={actionRef}
          aria-hidden={!isSwipedOpen}
          className="today-card__swipe-action"
        >
          <button
            aria-label={`Delete active task ${card.title}`}
            className="today-card__swipe-delete"
            disabled={isDiscarding}
            onClick={(e) => {
              e.stopPropagation()
              moveTaskToTrash(actionRef.current)
            }}
            tabIndex={isSwipedOpen ? 0 : -1}
            title="Delete task"
            type="button"
          >
            <svg
              aria-hidden="true"
              className="today-card__swipe-delete-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M5 6l1 13q.1 2 2 2h8q1.9 0 2-2l1-13M10 10v7M14 10v7" />
              <path
                className="today-card__swipe-lid"
                d="M3 6h18M9 6V4q0-1.5 1.5-1.5h3Q15 2.5 15 4v2"
              />
            </svg>
          </button>
        </div>
      ) : null}
      <article
        ref={cardElementRef}
        aria-label={detailsOpen ? `${card.title} description` : card.title}
        aria-busy={pending || isDiscarding || reopening}
        className="today-card"
        data-editable={editable || undefined}
        data-discarding={isDiscarding}
        data-done={done}
        data-glowing={glowing}
        data-pending={pending}
        data-priority={card.priority}
        data-reopening={reopening}
        data-status={missed ? "failed" : card.status}
        data-swipable={canSwipeToDelete}
        data-swiped={isSwipedOpen}
        id={todayTaskElementId(card.id)}
        onClick={handleCardClick}
        onClickCapture={ignoreSwipeClick}
        onPointerCancel={handlePointerEnd}
        onLostPointerCapture={handlePointerEnd}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        style={
          canSwipeToDelete && isSwipedOpen
            ? { transform: `translate3d(-${SWIPE_REVEAL_WIDTH}px, 0, 0)` }
            : undefined
        }
        tabIndex={-1}
      >
        <div className="today-card__flipper">
          <div
            aria-hidden={detailsOpen}
            className="today-card__front"
            inert={detailsOpen}
          >
            <span aria-hidden="true" className="today-card__icon">
              <Icon />
            </span>
            <div className="today-card__body">
              <div className="today-card__copy">
                <div className="today-card__heading-line">
                  {editable ? (
                    <button
                      type="button"
                      className="today-card__title"
                      aria-label={`Edit task ${card.title}`}
                      onClick={() => {
                        if (!isSwipedOpen)
                          onEdit?.({ card, scheduleOnly: false })
                      }}
                    >
                      {card.title}
                    </button>
                  ) : (
                    <p className="today-card__title">{card.title}</p>
                  )}
                  <span className="today-card__heading-actions">
                    {hasDescription ? (
                      <button
                        aria-label={`View description for ${card.title}`}
                        className="today-card__details-trigger"
                        onClick={() => {
                          setDetailsOpen(true)
                        }}
                        title="View note"
                        type="button"
                      >
                        <MessageSquareText aria-hidden="true" />
                        <span>Note</span>
                      </button>
                    ) : null}
                    {completed ? (
                      <span className="today-card__completed">Completed</span>
                    ) : missed ? (
                      <span className="today-card__missed">Missed</span>
                    ) : (
                      <span className="today-card__priority">
                        {card.priority}
                      </span>
                    )}
                  </span>
                </div>
              </div>
              {completed || missed ? (
                <span className="today-card__type" data-type={card.taskType}>
                  {formatTaskTypeLabel(card)}
                </span>
              ) : null}
              {!completed && !missed && !reopening ? (
                <TaskClassificationControl
                  card={card}
                  onClassified={onClassified}
                  onSchedule={(task) =>
                    onEdit?.({ card: task, scheduleOnly: true })
                  }
                />
              ) : null}
              <p className="today-card__meta">
                <span className="today-card__schedule">
                  {editable ? (
                    <button
                      type="button"
                      className="today-card__date"
                      aria-label={`Schedule ${card.title}`}
                      onClick={() => {
                        if (!isSwipedOpen)
                          onEdit?.({ card, scheduleOnly: true })
                      }}
                    >
                      <CalendarDays aria-hidden="true" />
                      <span>
                        {cardDateKey
                          ? showDateBadge
                            ? card.dateLabel
                            : "Edit time"
                          : "Add date"}
                      </span>
                    </button>
                  ) : showDateBadge ? (
                    <span className="today-card__date">
                      <CalendarDays aria-hidden="true" />
                      <span>{card.dateLabel}</span>
                    </span>
                  ) : null}
                  <span className="today-card__time">
                    <Clock3 aria-hidden="true" />
                    <span>{card.timeLabel}</span>
                  </span>
                </span>
                {card.steps > 0 ? (
                  <span className="today-card__facets">
                    <span className="today-card__steps">
                      {card.steps} steps
                    </span>
                  </span>
                ) : null}
              </p>
              {missed ? (
                <RestoreQuestScheduleDialog
                  details={{
                    customType: card.customType,
                    priority: card.priority,
                    taskType: card.taskType,
                  }}
                  input={{ questId: card.id, expectedVersion: card.version }}
                  mode="reschedule"
                  original={{ dueAt: card.dueAt, startAt: card.startAt }}
                  recurring={Boolean(card.recurrenceRule)}
                  onRestored={(task) => onRescheduled?.(task)}
                  timezone={timezone}
                  title={card.title}
                  triggerClassName="today-card__reschedule-btn"
                />
              ) : null}
            </div>
            {completed ? (
              <span
                role="img"
                aria-label={`${card.title} completed`}
                className="today-card__done"
              >
                <Check aria-hidden="true" />
              </span>
            ) : missed ? (
              historical ? (
                <span
                  aria-label={`${card.title} missed`}
                  className="today-card__failed"
                >
                  <CircleX aria-hidden="true" />
                </span>
              ) : (
                <button
                  aria-label={`Move missed task ${card.title} to Trash`}
                  className="today-card__discard"
                  data-discarding={isDiscarding}
                  disabled={isDiscarding}
                  onClick={(event) => moveTaskToTrash(event.currentTarget)}
                  title="Move to Trash"
                  type="button"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              )
            ) : (
              <button
                aria-label={`Clear ${card.title}`}
                className="today-card__check"
                data-done={done}
                disabled={pending || done || reopening}
                onClick={complete}
                type="button"
              >
                <Check
                  className={done ? "task-check-draw" : undefined}
                  aria-hidden="true"
                />
              </button>
            )}
          </div>
          {hasDescription ? (
            <div
              aria-hidden={!detailsOpen}
              className="today-card__back"
              inert={!detailsOpen}
            >
              <div className="today-card__note-heading">
                <span className="today-card__note-label">
                  <MessageSquareText aria-hidden="true" />
                  <span>
                    <small>Task note</small>
                    <strong>{card.title}</strong>
                  </span>
                </span>
                <button
                  aria-label={`Return to ${card.title}`}
                  className="today-card__details-back"
                  onClick={() => setDetailsOpen(false)}
                  type="button"
                >
                  <Undo2 aria-hidden="true" />
                  Back
                </button>
              </div>
              <p className="today-card__note-copy">{card.description}</p>
            </div>
          ) : null}
        </div>
      </article>
    </div>
  )
}
