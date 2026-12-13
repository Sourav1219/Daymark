"use client"

import {
  createContext,
  useContext,
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react"
import type { Route } from "next"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { flushSync } from "react-dom"
import {
  CalendarDays,
  CalendarCheck2,
  Check,
  ChevronDown,
  Circle,
  CircleCheckBig,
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
  TaskDeletedPopup,
  type DeletedTaskNotice,
} from "@/features/quests/components/task-deleted-popup"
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
import type { TodayCard, TodaySection } from "@/features/today/types"
import { triggerHaptic } from "@/lib/platform/platform-bridge"

import {
  captureFold,
  TaskTrashNotice,
  unfoldRestoredTask,
  type TodayDeletion,
} from "./task-trash-notice"

const priorityIcon: Record<QuestPriority, LucideIcon> = {
  critical: Flame,
  high: Zap,
  low: Circle,
  medium: Star,
}
import { TaskClassificationControl } from "./task-classification-control"
import { HomeDeletedRows } from "./home-deleted-rows"
import { RestoreQuestScheduleDialog } from "@/features/quests/components/restore-quest-schedule-dialog"
import type { TaskClassification } from "@/features/quests/domain/classification"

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
  onRescheduled?: ((task: RestoredTaskNotice) => void) | undefined
}>({ timezone: "UTC" })

type TodayTasksProps = Readonly<{
  timezone?: string
  onClassified?: ClassificationHandler | undefined
  empty: boolean
  focusedQuestId?: string | undefined
  historical?: boolean
  referenceNow?: string
  selectedDate?: string
  sections: readonly TodaySection[]
}>

export function TodayTasks({
  timezone = "UTC",
  onClassified,
  empty,
  focusedQuestId,
  historical = false,
  referenceNow,
  selectedDate,
  sections,
}: TodayTasksProps) {
  const showCompletion = useTaskCompletionCelebration()
  const router = useRouter()
  const lastFocusedQuestId = useRef<string | null>(null)
  const glowTimer = useRef<number | null>(null)
  const [deletedTask, setDeletedTask] = useState<TodayDeletion | null>(null)
  const dismissDeletion = useCallback((task: TodayDeletion) => {
    setDeletedTask((current) => (current === task ? null : current))
  }, [])
  const restoreId = useRef<string | null>(null)
  const [rescheduledTask, setRescheduledTask] =
    useState<RestoredTaskNotice | null>(null)
  const [optimisticallyDeletedIds, setOptimisticallyDeletedIds] = useState<
    ReadonlySet<string>
  >(() => new Set())
  const [optimisticallyReopened, setOptimisticallyReopened] = useState<
    ReadonlyMap<string, number | null>
  >(() => new Map())
  const [glowingQuestId, setGlowingQuestId] = useState<string | null>(null)
  const [now, setNow] = useState(() =>
    referenceNow ? new Date(referenceNow).getTime() : Date.now(),
  )
  const visibleSections = useMemo(() => {
    const reopenedCards = sections.flatMap((section) =>
      section.cards
        .filter(
          (card) =>
            card.status === "completed" && optimisticallyReopened.has(card.id),
        )
        .map((card) => ({
          ...card,
          completedAt: null,
          status: "open" as const,
          version: optimisticallyReopened.get(card.id) ?? card.version + 1,
        })),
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
            !(completedSection && optimisticallyReopened.has(card.id)),
        )
        .map((card) =>
          optimisticallyReopened.has(card.id)
            ? {
                ...card,
                completedAt: null,
                status: "open" as const,
                version:
                  optimisticallyReopened.get(card.id) ?? card.version + 1,
              }
            : card,
        )

      return {
        ...section,
        cards: [
          ...cards,
          ...(section.title === "My tasks" ? reopenedCards : []),
        ],
      }
    })

    if (!hasActiveSection && reopenedCards.length > 0) {
      preparedSections.unshift({ cards: reopenedCards, title: "My tasks" })
    }

    return preparedSections.filter((section) => section.cards.length > 0)
  }, [optimisticallyDeletedIds, optimisticallyReopened, sections])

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

      if (detail.phase === "started") beginTaskGlow(detail.questId)
    }

    window.addEventListener(taskCompletionUndoEvent, handleCompletionUndo)
    return () =>
      window.removeEventListener(taskCompletionUndoEvent, handleCompletionUndo)
  }, [beginTaskGlow])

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

  return (
    <TodayTaskContext.Provider
      value={{
        onClassified,
        onRescheduled: setRescheduledTask,
        selectedDate,
        timezone,
      }}
    >
      {rescheduledTask ? (
        <TaskRescheduledPopup
          onDismiss={() => setRescheduledTask(null)}
          task={rescheduledTask}
        />
      ) : null}
      {deletedTask?.kind === "cancelled" ? (
        <TaskTrashNotice
          key={deletedTask.id}
          task={deletedTask}
          onDismiss={dismissDeletion}
        />
      ) : deletedTask ? (
        <TaskDeletedPopup
          onDismiss={() => dismissDeletion(deletedTask)}
          task={deletedTask}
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
          {!historical ? (
            <Link className="today-empty__create" href="/quests">
              <Plus aria-hidden="true" />
              Create task
            </Link>
          ) : null}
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
              <div className="today-section__cards">
                {section.cards.map((card) => (
                  <TodayTaskCard
                    card={card}
                    focused={card.id === focusedQuestId}
                    glowing={card.id === glowingQuestId}
                    historical={historical}
                    key={`${card.id}:${card.status}:${
                      optimisticallyReopened.get(card.id) === null
                        ? "reopening"
                        : "ready"
                    }`}
                    now={now}
                    onCompleted={showCompletion}
                    onDeleteRollback={rollbackDelete}
                    onDeleteStarted={deleteStarted}
                    reopening={optimisticallyReopened.get(card.id) === null}
                  />
                ))}
              </div>
            </section>
          )
        })}
    </TodayTaskContext.Provider>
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
  const { timezone } = useContext(TodayTaskContext)
  const completionDate = (card: TodayCard) =>
    card.completedAt
      ? new Intl.DateTimeFormat("en-GB", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: timezone,
        }).format(new Date(card.completedAt))
      : null

  return (
    <section
      className="today-section today-section--completed"
      data-collapsed={collapsed}
    >
      <div className="today-section__heading">
        <div className="today-section__heading-title-group">
          <h2 className="today-section__title">{section.title}</h2>
        </div>
        <button
          aria-expanded={!collapsed}
          aria-label={`${section.title}, ${section.cards.length} ${
            section.cards.length === 1 ? "task" : "tasks"
          }`}
          className="today-section__count-badge today-section__count-badge--toggle"
          onClick={() => setCollapsed((prev) => !prev)}
          type="button"
        >
          <span>
            {section.cards.length}{" "}
            {section.cards.length === 1 ? "task" : "tasks"}
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`today-section__chevron ${
              collapsed ? "today-section__chevron--collapsed" : ""
            }`}
          />
        </button>
      </div>
      {!collapsed ? (
        <div className="today-section__cards">
          {section.cards.map((card, index) => (
            <Fragment key={card.id}>
              {completionDate(card) &&
              (index === 0 ||
                completionDate(section.cards[index - 1]!) !==
                  completionDate(card)) ? (
                <h3 className="home-history-date">{completionDate(card)}</h3>
              ) : null}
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
            </Fragment>
          ))}
        </div>
      ) : null}
    </section>
  )
}

const SWIPE_REVEAL_WIDTH = 60

function applyCardDragTransform(
  element: HTMLElement | null,
  translateX: number,
  isStarting = false,
) {
  if (!element) return
  if (isStarting) {
    element.setAttribute("data-dragging", "true")
    element.style.transition = "none"
  }
  const reveal = Math.max(0, Math.min(1, -translateX / SWIPE_REVEAL_WIDTH))
  element.parentElement?.style.setProperty("--reveal", String(reveal))
  element.style.transform = `translate3d(${translateX}px, 0, 0)`
}

function applyCardSnapTransform(
  element: HTMLElement | null,
  translateX: number,
) {
  if (!element) return
  element.removeAttribute("data-dragging")
  element.style.transition = "transform var(--swipe-settle)"
  element.style.transform =
    translateX === 0
      ? "translate3d(0, 0, 0)"
      : `translate3d(${translateX}px, 0, 0)`
}

function clearCardTransform(element: HTMLElement | null) {
  if (!element) return
  element.removeAttribute("data-dragging")
  element.style.transition = ""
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
  const { selectedDate, timezone, onClassified, onRescheduled } =
    useContext(TodayTaskContext)
  const [pending, startTransition] = useTransition()
  const [detailsOpen, setDetailsOpen] = useState(false)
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
    setDone(true)
    startTransition(async () => {
      const result = await completeQuestAction({
        expectedVersion: card.version,
        questId: card.id,
      })

      if (result.ok) {
        const progression = result.data.progression
        onCompleted({
          currentStreak: progression?.currentStreak,
          id: result.data.id,
          streakIncreased: progression?.streakIncreased,
          title: card.title,
          timezone: progression?.timezone,
          version: result.data.version,
          xpEarned: progression?.xpDelta ?? 0,
        })

        if (focused) {
          const nextUrl = new URL(window.location.href)
          nextUrl.searchParams.delete("task")
          router.replace(
            `${nextUrl.pathname}${nextUrl.search}${nextUrl.hash}` as Route,
            { scroll: false },
          )
        } else {
          router.refresh()
        }
      } else {
        setDone(false)
        toast.error(result.error.message)
      }
    })
  }

  function moveTaskToTrash(kind: DeletedTaskNotice["kind"]) {
    if (isDiscarding) return
    triggerHaptic("heavy")

    const fold =
      kind === "cancelled"
        ? captureFold(cardElementRef.current, actionRef.current)
        : undefined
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
        kind,
        title: card.title,
        ...(kind === "cancelled" ? { restore: undo, fold } : {}),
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
    !missed &&
    !historical &&
    !reopening &&
    !isDiscarding &&
    !detailsOpen

  const actionRef = useRef<HTMLDivElement | null>(null)
  const shellElementRef = useRef<HTMLDivElement | null>(null)
  const cardElementRef = useRef<HTMLElement | null>(null)
  const [isSwipedOpen, setIsSwipedOpen] = useState(false)

  const dragStartX = useRef(0)
  const dragStartY = useRef(0)
  const currentTranslateX = useRef(0)
  const isDraggingRef = useRef(false)
  const hasLockedDirection = useRef(false)
  const isHorizontalSwipe = useRef(false)
  const wasDragged = useRef(false)
  const activePointerId = useRef<number | null>(null)

  const startDrag = useCallback(
    (clientX: number, clientY: number, target: EventTarget | null) => {
      if (!canSwipeToDelete) return false
      const el = target as HTMLElement | null
      if (
        el?.closest(
          "button, a, input, select, textarea, [data-slot='checkbox']",
        )
      ) {
        return false
      }

      dragStartX.current = clientX
      dragStartY.current = clientY
      currentTranslateX.current = isSwipedOpen ? -SWIPE_REVEAL_WIDTH : 0
      hasLockedDirection.current = false
      isHorizontalSwipe.current = false
      wasDragged.current = false
      return true
    },
    [canSwipeToDelete, isSwipedOpen],
  )

  const moveDrag = useCallback(
    (clientX: number, clientY: number) => {
      if (!canSwipeToDelete) return

      const diffX = clientX - dragStartX.current
      const diffY = clientY - dragStartY.current

      if (!hasLockedDirection.current) {
        const distance = Math.hypot(diffX, diffY)
        if (distance > 6) {
          hasLockedDirection.current = true
          if (Math.abs(diffY) > Math.abs(diffX)) {
            isHorizontalSwipe.current = false
            return
          }
          isHorizontalSwipe.current = true
          wasDragged.current = true
          isDraggingRef.current = true
          shellElementRef.current?.setAttribute("data-dragging", "true")
          applyCardDragTransform(
            cardElementRef.current,
            currentTranslateX.current,
            true,
          )
        } else {
          return
        }
      }

      if (isHorizontalSwipe.current && cardElementRef.current) {
        wasDragged.current = true
        // Right-to-left swipe reveals delete button on right
        // diffX < 0 when moving from right to left
        const base = isSwipedOpen ? -SWIPE_REVEAL_WIDTH : 0
        const targetX = base + diffX

        let clampedX: number
        if (targetX > 0) {
          // Smooth rubber-band resistance dragging right
          clampedX = (targetX * 0.18) / (1 + targetX * 0.008)
        } else if (targetX < -SWIPE_REVEAL_WIDTH) {
          // Smooth rubber-band resistance dragging left past reveal width
          const overscroll = Math.abs(targetX) - SWIPE_REVEAL_WIDTH
          const damped = (overscroll * 3) / (15 + overscroll)
          clampedX = -(SWIPE_REVEAL_WIDTH + damped)
        } else {
          clampedX = targetX
        }

        currentTranslateX.current = clampedX
        // 120 FPS direct hardware-accelerated transform without React re-render overhead
        applyCardDragTransform(cardElementRef.current, clampedX)
      }
    },
    [canSwipeToDelete, isSwipedOpen],
  )

  const endDrag = useCallback(() => {
    if (!canSwipeToDelete) return

    if (isHorizontalSwipe.current) {
      isDraggingRef.current = false
      hasLockedDirection.current = false
      isHorizontalSwipe.current = false

      shellElementRef.current?.removeAttribute("data-dragging")

      const shouldOpen = currentTranslateX.current < -SWIPE_REVEAL_WIDTH / 2

      if (shouldOpen) {
        currentTranslateX.current = -SWIPE_REVEAL_WIDTH
        applyCardSnapTransform(cardElementRef.current, -SWIPE_REVEAL_WIDTH)
        setIsSwipedOpen(true)
      } else {
        currentTranslateX.current = 0
        applyCardSnapTransform(cardElementRef.current, 0)
        setIsSwipedOpen(false)
      }

      window.setTimeout(() => {
        wasDragged.current = false
      }, 50)
    }
  }, [canSwipeToDelete])

  const handlePointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      if (startDrag(e.clientX, e.clientY, e.target)) {
        activePointerId.current = e.pointerId
      }
    },
    [startDrag],
  )

  const handlePointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (
        activePointerId.current !== null &&
        e.pointerId !== activePointerId.current
      )
        return
      if (e.pointerType === "mouse" && e.buttons !== 1) return
      moveDrag(e.clientX, e.clientY)
      if (
        isHorizontalSwipe.current &&
        typeof e.currentTarget.setPointerCapture === "function"
      ) {
        try {
          e.currentTarget.setPointerCapture(e.pointerId)
        } catch {}
      }
    },
    [moveDrag],
  )

  const handlePointerEnd = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      if (
        activePointerId.current !== null &&
        e.pointerId === activePointerId.current
      ) {
        if (typeof e.currentTarget.releasePointerCapture === "function") {
          try {
            e.currentTarget.releasePointerCapture(e.pointerId)
          } catch {}
        }
        activePointerId.current = null
      }
      endDrag()
    },
    [endDrag],
  )

  const handleTouchStart = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const touch = e.touches[0]
      if (!touch) return
      startDrag(touch.clientX, touch.clientY, e.target)
    },
    [startDrag],
  )

  const handleTouchMove = useCallback(
    (e: React.TouchEvent<HTMLElement>) => {
      const touch = e.touches[0]
      if (!touch) return
      moveDrag(touch.clientX, touch.clientY)
    },
    [moveDrag],
  )

  const handleTouchEnd = useCallback(() => {
    endDrag()
  }, [endDrag])

  const handleCardClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (wasDragged.current) {
        e.preventDefault()
        e.stopPropagation()
        wasDragged.current = false
        return
      }
      if (isSwipedOpen) {
        e.preventDefault()
        e.stopPropagation()
        setIsSwipedOpen(false)
        applyCardSnapTransform(cardElementRef.current, 0)
      }
    },
    [isSwipedOpen],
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

    window.addEventListener("pointerdown", handleOutsidePointerDown)
    return () => {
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
              moveTaskToTrash("cancelled")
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
        onPointerCancel={handlePointerEnd}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onTouchCancel={handleTouchEnd}
        onTouchEnd={handleTouchEnd}
        onTouchMove={handleTouchMove}
        onTouchStart={handleTouchStart}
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
                  <p className="today-card__title">{card.title}</p>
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
              {!completed && !missed && !reopening ? (
                <TaskClassificationControl
                  card={card}
                  onClassified={onClassified}
                  timezone={timezone}
                />
              ) : null}
              <p className="today-card__meta">
                <span className="today-card__schedule">
                  {showDateBadge ? (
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
                  input={{ questId: card.id, expectedVersion: card.version }}
                  mode="reschedule"
                  onRestored={(task) => onRescheduled?.(task)}
                  timezone={timezone}
                  title={card.title}
                  triggerClassName="today-card__reschedule-btn"
                />
              ) : null}
            </div>
            {completed ? (
              <span
                aria-label={`${card.title} completed`}
                className="today-card__done"
              >
                <CircleCheckBig aria-hidden="true" />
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
                  onClick={() => moveTaskToTrash("missed")}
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
                <Check aria-hidden="true" />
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
