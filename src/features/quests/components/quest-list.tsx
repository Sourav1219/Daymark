"use client"

import { calculateQuestXp } from "@/features/progression/domain/progression"

import type { KeyboardEvent, ReactNode } from "react"
import {
  useEffect,
  useOptimistic,
  useRef,
  useState,
  useTransition,
} from "react"
import { useRouter } from "next/navigation"
import {
  ArchiveRestore,
  CalendarClock,
  Check,
  CircleCheckBig,
  Clock3,
  Info,
  ListPlus,
  CornerDownRight,
  ListChecks,
  PanelsTopLeft,
  RotateCcw,
  Trash2,
  Undo2,
} from "lucide-react"
import { toast } from "sonner"

import { CompanionFigure } from "@/features/authentication/ui/welcome/companion-figure"
import { ConfirmationDialog } from "@/components/system/confirmation-dialog"
import { EmptyState } from "@/components/system/empty-state"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { AttachmentManager } from "@/features/attachments/components/attachment-manager"
import type { AttachmentView } from "@/features/attachments/domain/types"
import {
  completeQuestAction,
  reopenQuestAction,
  reorderQuestsAction,
  restoreQuestAction,
  softDeleteQuestAction,
  type QuestTransitionInput,
} from "@/features/quests/application/actions"
import { PermanentDeleteSheet } from "@/features/quests/components/permanent-delete-sheet"
import { QuestEditForm } from "@/features/quests/components/quest-edit-form"
import { useTaskCompletionCelebration } from "@/features/quests/components/task-completion-celebration-provider"
import type {
  QuestGateOption,
  QuestParentOption,
} from "@/features/quests/components/quest-form-fields"
import { QuestLabelControl } from "@/features/quests/components/quest-label-control"
import { QuestOrderControls } from "@/features/quests/components/quest-order-controls"
import { RestoreQuestScheduleDialog } from "@/features/quests/components/restore-quest-schedule-dialog"
import { QuestSubquestForm } from "@/features/quests/components/quest-subquest-form"
import {
  TaskDeletedPopup,
  type DeletedTaskNotice,
} from "@/features/quests/components/task-deleted-popup"
import {
  TaskRestoredPopup,
  type RestoredTaskNotice,
} from "@/features/quests/components/task-restored-popup"
import { formatTaskTypeLabel } from "@/features/quests/domain/classification"
import { maxSubquestDepth } from "@/features/quests/domain/subquest-depth"
import { canRestoreTrashedTask } from "@/features/quests/domain/trash-recovery"
import { questPageSize, type QuestView } from "@/features/quests/domain/types"
import type { ActionResult } from "@/lib/actions/action-result"
import type { QuestMutationSummary } from "@/features/quests/mutations/quest-mutation-service"
import {
  defaultTimezone,
  formatZonedDateTime,
  addDaysToLocalDate,
  formatZonedLocalInput,
} from "@/features/reminders/domain/timezone"
import { useOffline } from "@/features/offline/components/offline-provider"

type QuestListMode = "active" | "cleared" | "deleted" | "today"

export type QuestLabelOption = Readonly<{
  id: string
  name: string
  colorToken: string
  version?: number | undefined
}>

type QuestListProps = Readonly<{
  attachmentsByQuest?: Readonly<Record<string, readonly AttachmentView[]>>
  cacheOffline?: boolean
  emptyDescription?: string | undefined
  emptyTitle?: string | undefined
  gates?: readonly QuestGateOption[] | undefined
  labels?: readonly QuestLabelOption[] | undefined
  mode: QuestListMode
  parentOptions?: readonly QuestParentOption[] | undefined
  quests: readonly QuestView[]
  referenceNow?: string
  reorderable?: boolean | undefined
  storageAvailable?: boolean
  timezone?: string | undefined
}>

type QuestListEntry = QuestView & Readonly<{ optimistic?: boolean }>

type QuestOptimisticAction =
  | Readonly<{ questId: string; type: "complete" }>
  | Readonly<{ quests: readonly QuestListEntry[]; type: "reorder" }>

const labelBadgeStyles: Record<string, string> = {
  "mana-violet": "border-mana-violet/40 bg-mana-violet/10 text-mana-violet",
  "spectral-cyan":
    "border-spectral-cyan/40 bg-spectral-cyan/10 text-spectral-cyan",
  "status-danger": "border-danger/40 bg-danger/10 text-danger",
  "status-success": "border-success/40 bg-success/10 text-success",
  "status-warning": "border-warning/40 bg-warning/10 text-warning",
  "system-blue": "border-system-blue/40 bg-system-blue/10 text-spectral-cyan",
}

const fallbackLabelBadgeStyle =
  "border-border-strong bg-surface-inset text-ink-muted"

function emptyIcon(mode: QuestListMode) {
  if (mode === "cleared") {
    return <CircleCheckBig aria-hidden="true" className="size-6" />
  }

  if (mode === "deleted") {
    return (
      <span className="trash-scene" aria-hidden="true">
        <span className="trash-scene__bin">
          <span className="trash-scene__lid" />
        </span>
        <span className="trash-scene__fox">
          <CompanionFigure />
        </span>
      </span>
    )
  }

  if (mode === "today") {
    return <CalendarClock aria-hidden="true" className="size-6" />
  }

  return <ListChecks aria-hidden="true" className="size-6" />
}

function resultToast(
  result: ActionResult<QuestMutationSummary>,
  successMessage: string,
) {
  if (result.ok) {
    toast.success(successMessage)
  } else {
    toast.error(result.error.message)
  }
}

function progressionMutationMessage(
  result: ActionResult<QuestMutationSummary>,
  baseMessage: string,
  positiveVerb: string,
) {
  if (!result.ok || !result.data.progression?.xpDelta) return baseMessage
  const delta = result.data.progression.xpDelta

  return delta < 0
    ? `${baseMessage}; ${Math.abs(delta)} points reversed`
    : `${baseMessage}; ${delta} points ${positiveVerb}`
}

function QuestFeedback({
  announcement,
}: Readonly<{
  announcement: string
}>) {
  return (
    <>
      <p
        aria-atomic="true"
        aria-live="polite"
        className="sr-only"
        role="status"
      >
        {announcement}
      </p>
    </>
  )
}

function StraightMutationButton({
  input,
  kind,
  onRestored,
  quest,
  title,
}: Readonly<{
  input: QuestTransitionInput
  kind: "reopen" | "restore"
  onRestored?: (task: RestoredTaskNotice) => void
  quest: QuestView
  title?: string
}>) {
  const [isPending, startTransition] = useTransition()
  const { queueTransition } = useOffline()

  function runMutation() {
    startTransition(async () => {
      try {
        if (!navigator.onLine && kind === "reopen") {
          await queueTransition(quest, "reopen")
          toast.success("Task reopen queued for reconnection")
          return
        }
        const result =
          kind === "reopen"
            ? await reopenQuestAction(input)
            : await restoreQuestAction(input)
        if (result.ok && kind === "restore" && title) {
          onRestored?.({ id: result.data.id, title })
        }
        if (kind === "restore" && result.ok) return

        resultToast(
          result,
          progressionMutationMessage(
            result,
            kind === "reopen"
              ? "Task returned to the active list"
              : "Task restored",
            "restored",
          ),
        )
      } catch {
        toast.error(
          "The task request could not be completed. Refresh and retry.",
        )
      }
    })
  }

  return (
    <Button disabled={isPending} onClick={runMutation} variant="outline">
      {kind === "reopen" ? (
        <RotateCcw aria-hidden="true" />
      ) : (
        <ArchiveRestore aria-hidden="true" />
      )}
      {isPending
        ? kind === "reopen"
          ? "Reopening"
          : "Restoring"
        : kind === "reopen"
          ? "Reopen Task"
          : "Restore Task"}
    </Button>
  )
}

function DeleteQuestControl({
  input,
  quest,
  title,
}: Readonly<{
  input: QuestTransitionInput
  quest: QuestView
  title: string
}>) {
  const [isPending, startTransition] = useTransition()
  const { queueTransition } = useOffline()

  function deleteQuest() {
    startTransition(async () => {
      try {
        if (!navigator.onLine) {
          await queueTransition(quest, "delete")
          toast.success("Task deletion queued for reconnection")
          return
        }
        const result = await softDeleteQuestAction(input)
        resultToast(
          result,
          progressionMutationMessage(result, "Task moved to Trash", "awarded"),
        )
      } catch {
        toast.error("The task could not be moved. Refresh and retry.")
      }
    })
  }

  return (
    <ConfirmationDialog
      confirmLabel={isPending ? "Moving task" : "Move to Trash"}
      description={`“${title}” will leave active views but can be restored from Trash.`}
      onConfirm={deleteQuest}
      title="Move this task to Trash?"
      trigger={
        <Button
          type="button"
          aria-label="Delete Task"
          title="Delete task"
          variant="ghost"
          className="task-delete"
        >
          <Trash2 aria-hidden="true" />
        </Button>
      }
      triggerLabel="Delete Task"
      variant="destructive"
    />
  )
}

function QuestDates({
  quest,
  timezone,
}: Readonly<{ quest: QuestView; timezone: string }>) {
  if (!quest.startAt && !quest.dueAt && !quest.completedAt) {
    return null
  }

  return (
    <dl className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-ink-muted">
      {quest.startAt ? (
        <div className="flex gap-1.5">
          <dt>Starts</dt>
          <dd>
            <time dateTime={quest.startAt}>
              {formatZonedDateTime(new Date(quest.startAt), timezone)}
            </time>
          </dd>
        </div>
      ) : null}
      {quest.dueAt ? (
        <div className="flex gap-1.5">
          <dt>Due</dt>
          <dd>
            <time dateTime={quest.dueAt}>
              {formatZonedDateTime(new Date(quest.dueAt), timezone)}
            </time>
          </dd>
        </div>
      ) : null}
      {quest.completedAt ? (
        <div className="flex gap-1.5">
          <dt>Completed</dt>
          <dd>
            <time dateTime={quest.completedAt}>
              {formatZonedDateTime(new Date(quest.completedAt), timezone)}
            </time>
          </dd>
        </div>
      ) : null}
    </dl>
  )
}

type QuestCardProps = Readonly<{
  canMoveDown: boolean
  canMoveUp: boolean
  completionPending: boolean
  depth: number
  dragged: boolean
  gates?: readonly QuestGateOption[] | undefined
  labels?: readonly QuestLabelOption[] | undefined
  mode: QuestListMode
  onComplete: (quest: QuestView) => void
  onMoveDown: () => void
  onMoveUp: () => void
  onOrderPointerDown: () => void
  onPermanentlyDeleted: (task: DeletedTaskNotice) => void
  onRestored: (task: RestoredTaskNotice) => void
  quest: QuestListEntry
  reorderable: boolean
  attachments: readonly AttachmentView[]
  storageAvailable: boolean
  timezone: string
  referenceNow: string
}>

const trashTime = (timezone: string) =>
  new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  })
const trashDay = (timezone: string) =>
  new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: timezone,
  })

function trashMeta(quest: QuestView, referenceNow: string, timezone: string) {
  const type = formatTaskTypeLabel(quest)
  if (!quest.deletedAt) return type
  const instant = new Date(quest.deletedAt)
  const deleted = formatZonedLocalInput(instant, timezone).slice(0, 10)
  const today = formatZonedLocalInput(referenceNow, timezone).slice(0, 10)
  const when =
    deleted === today
      ? trashTime(timezone).format(instant)
      : deleted === addDaysToLocalDate(today, -1)
        ? "Yesterday"
        : trashDay(timezone).format(instant)
  return `${type} · ${when}`
}

function QuestCard({
  attachments,
  canMoveDown,
  canMoveUp,
  completionPending,
  depth,
  dragged,
  gates,
  labels,
  mode,
  onComplete,
  onMoveDown,
  onMoveUp,
  onOrderPointerDown,
  onPermanentlyDeleted,
  onRestored,
  quest,
  referenceNow,
  reorderable,
  storageAvailable,
  timezone,
}: QuestCardProps) {
  const titleId = `quest-${quest.id}-title`
  const input = { expectedVersion: quest.version, questId: quest.id }
  const canAddSubquest =
    (mode === "active" || mode === "today") && depth < maxSubquestDepth
  const restorable = canRestoreTrashedTask(
    quest.deletedAt,
    referenceNow,
    timezone,
  )

  if (mode === "deleted") {
    return (
      <article
        aria-labelledby={titleId}
        className="trash-row"
        data-priority={quest.priority}
        data-quest-id={quest.id}
        data-restorable={restorable}
      >
        <div className="trash-row__main">
          <div className="trash-row__heading">
            <h3 className="trash-row__title" id={titleId}>
              {quest.title}
            </h3>
            {quest.priority === "high" || quest.priority === "critical" ? (
              <span className="trash-row__priority">
                {quest.priority === "critical" ? "Critical" : "High"}
              </span>
            ) : null}
          </div>
          <p className="trash-row__meta">
            <span
              aria-hidden="true"
              className="trash-row__type"
              data-type={quest.taskType ?? "personal"}
            />
            <span className="trash-row__meta-text">
              {trashMeta(quest, referenceNow, timezone)}
            </span>
          </p>
        </div>
        {restorable ? (
          <RestoreQuestScheduleDialog
            input={input}
            onRestored={onRestored}
            original={{ dueAt: quest.dueAt, startAt: quest.startAt }}
            referenceNow={referenceNow}
            timezone={timezone}
            title={quest.title}
            triggerClassName="trash-row__restore"
            triggerIcon={<Undo2 aria-hidden="true" />}
            triggerLabel={
              <>
                Restore <span className="sr-only">task</span>
              </>
            }
          />
        ) : null}
        <PermanentDeleteSheet
          onDeleted={onPermanentlyDeleted}
          quest={quest}
          referenceNow={referenceNow}
          timezone={timezone}
        >
          <button
            type="button"
            aria-label="Delete task forever"
            className="trash-row__delete"
          >
            <Trash2 aria-hidden="true" />
          </button>
        </PermanentDeleteSheet>
      </article>
    )
  }

  return (
    <Card
      aria-labelledby={titleId}
      className="quest-card border-border-soft bg-card/78 shadow-panel"
      data-lifted={dragged || undefined}
      data-priority={quest.priority}
      data-quest-id={quest.id}
      role="article"
    >
      <CardHeader>
        <div className="task-heading">
          <div className="min-w-0">
            <CardTitle className="text-lg" id={titleId}>
              {quest.title}
            </CardTitle>
            <div className="task-meta">
              <span className="task-priority">{quest.priority} priority</span>
              {quest.status === "failed" && (
                <Badge variant="outline">Missed</Badge>
              )}
              {quest.parentTaskId ? (
                <Badge variant="outline">
                  <CornerDownRight aria-hidden="true" className="size-3" />
                  Subtask
                </Badge>
              ) : null}
              {quest.subquestCount > 0 ? (
                <Badge variant="outline">
                  {quest.subquestCount} subtask
                  {quest.subquestCount === 1 ? "" : "s"}
                </Badge>
              ) : null}
              {quest.gateName ? (
                <Badge
                  className="border-mana-violet/40 bg-mana-violet/10 text-mana-violet"
                  variant="outline"
                >
                  <PanelsTopLeft aria-hidden="true" className="size-3" />
                  {quest.gateName}
                </Badge>
              ) : null}
              {quest.recurrenceRule ? (
                <Badge variant="outline">
                  <CalendarClock aria-hidden="true" className="size-3" />
                  Recurring
                </Badge>
              ) : null}
              {quest.labels.map((label) => (
                <Badge
                  className={
                    labelBadgeStyles[label.colorToken] ??
                    fallbackLabelBadgeStyle
                  }
                  key={label.id}
                  variant="outline"
                >
                  {label.name}
                </Badge>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 self-start">
            {quest.optimistic ? (
              <Badge aria-label="Task is saving" variant="outline">
                Saving
              </Badge>
            ) : null}
            {reorderable && !quest.optimistic ? (
              <QuestOrderControls
                canMoveDown={canMoveDown}
                canMoveUp={canMoveUp}
                disabled={completionPending}
                onMoveDown={onMoveDown}
                onMoveUp={onMoveUp}
                onPointerDown={onOrderPointerDown}
                title={quest.title}
              />
            ) : null}
          </div>
        </div>
      </CardHeader>
      <CardContent className="grid gap-4">
        {quest.description ? (
          <p className="leading-6 text-ink-muted whitespace-pre-wrap">
            {quest.description}
          </p>
        ) : null}
        <QuestDates quest={quest} timezone={timezone} />

        {!quest.optimistic ? (
          <AttachmentManager
            attachments={attachments}
            canUpload
            key={attachments
              .map(({ id, version }) => `${id}:${version}`)
              .join("|")}
            questId={quest.id}
            storageAvailable={storageAvailable}
          />
        ) : null}

        {!quest.optimistic && (
          <div className="task-tools">
            <QuestEditForm gates={gates} quest={quest} timezone={timezone} />

            {labels ? (
              <QuestLabelControl labels={labels} quest={quest} />
            ) : null}

            {canAddSubquest ? (
              <details>
                <summary className="motion-interactive w-fit cursor-pointer rounded-control px-2 py-1 text-sm font-medium text-system-blue hover:text-spectral-cyan focus-visible:outline-none">
                  <ListPlus aria-hidden="true" />
                  Add Subtask
                </summary>
                <QuestSubquestForm
                  gates={gates}
                  parentQuest={quest}
                  timezone={timezone}
                />
              </details>
            ) : null}
          </div>
        )}
        <div className="task-actions">
          {(mode === "active" || mode === "today") &&
          quest.status === "open" ? (
            <Button
              variant="outline"
              aria-label={`Complete ${quest.title}`}
              disabled={completionPending || quest.optimistic}
              onClick={() => onComplete(quest)}
            >
              <Check aria-hidden="true" />
              Complete task
            </Button>
          ) : null}
          {mode === "cleared" ? (
            <StraightMutationButton input={input} kind="reopen" quest={quest} />
          ) : null}
          {!quest.optimistic ? (
            <DeleteQuestControl
              input={input}
              quest={quest}
              title={quest.title}
            />
          ) : null}
        </div>
      </CardContent>
    </Card>
  )
}

function actualQuestDepth(
  quest: QuestView,
  parentsById: ReadonlyMap<string, QuestParentOption>,
): number {
  let parentId = quest.parentTaskId
  let depth = 0
  const visited = new Set<string>()

  while (parentId && depth < maxSubquestDepth) {
    if (visited.has(parentId)) {
      return maxSubquestDepth
    }

    visited.add(parentId)
    depth += 1
    const parent = parentsById.get(parentId)

    if (!parent && depth < maxSubquestDepth) {
      return maxSubquestDepth
    }

    parentId = parent?.parentTaskId ?? null
  }

  return depth
}

export function QuestList({
  attachmentsByQuest = {},
  cacheOffline = false,
  emptyDescription,
  emptyTitle,
  gates,
  labels,
  mode,
  parentOptions,
  quests,
  referenceNow = new Date().toISOString(),
  reorderable = false,
  storageAvailable = false,
  timezone = defaultTimezone,
}: QuestListProps) {
  const router = useRouter()
  const [completionPending, startCompletion] = useTransition()
  const [reorderPending, startReorder] = useTransition()
  const [rootLimit, setRootLimit] = useState(questPageSize)
  const [announcement, setAnnouncement] = useState("")
  const [restoredTask, setRestoredTask] = useState<RestoredTaskNotice | null>(
    null,
  )
  const [permanentlyDeletedTask, setPermanentlyDeletedTask] =
    useState<DeletedTaskNotice | null>(null)
  const [draggedQuestId, setDraggedQuestId] = useState<string | null>(null)
  const draggedQuestIdRef = useRef<string | null>(null)
  const {
    isOffline,
    pendingCount,
    queueCompletion,
    snapshotQuests,
    offlineCompletedIds,
  } = useOffline()
  useEffect(() => {
    if (cacheOffline && !isOffline && pendingCount === 0) {
      void snapshotQuests(quests).catch(() => {})
    }
  }, [cacheOffline, isOffline, pendingCount, quests, snapshotQuests])
  const canReorder =
    reorderable &&
    !isOffline &&
    pendingCount === 0 &&
    offlineCompletedIds.size === 0
  const showCompletion = useTaskCompletionCelebration()
  const visibleBaseQuests = quests.filter(
    ({ id }) => !offlineCompletedIds.has(id),
  )
  const [optimisticQuests, applyOptimisticAction] = useOptimistic(
    visibleBaseQuests,
    (current, action: QuestOptimisticAction) =>
      action.type === "complete"
        ? current.filter((quest) => quest.id !== action.questId)
        : [...action.quests],
  )
  useEffect(() => {
    function finishPointerOrder() {
      draggedQuestIdRef.current = null
      setDraggedQuestId(null)
    }

    window.addEventListener("blur", finishPointerOrder)
    window.addEventListener("pointerup", finishPointerOrder)
    window.addEventListener("pointercancel", finishPointerOrder)
    return () => {
      window.removeEventListener("blur", finishPointerOrder)
      window.removeEventListener("pointerup", finishPointerOrder)
      window.removeEventListener("pointercancel", finishPointerOrder)
    }
  }, [])

  function completeQuestOptimistically(quest: QuestView) {
    startCompletion(async () => {
      applyOptimisticAction({ questId: quest.id, type: "complete" })
      setAnnouncement(`${quest.title} is being completed.`)

      try {
        if (!navigator.onLine) {
          await queueCompletion(quest)
          toast.success("Task completion queued for reconnection")
          setAnnouncement(
            `${quest.title} was completed locally and queued for synchronization.`,
          )
          return
        }

        const result = await completeQuestAction({
          expectedVersion: quest.version,
          questId: quest.id,
        })
        if (result.ok) {
          const progression = result.data.progression
          const progressionMessage = progression
            ? ` ${progression.xpDelta} points earned.`
            : ""
          setAnnouncement(`${quest.title} completed.${progressionMessage}`)
          showCompletion({
            caughtUpCount: progression?.caughtUpCount,
            currentStreak: progression?.currentStreak,
            id: result.data.id,
            personalBest: progression?.personalBest,
            streakIncreased: progression?.streakIncreased,
            title: quest.title,
            timezone: progression?.timezone,
            version: result.data.version,
            baseXp: calculateQuestXp(quest.priority),
            xpEarned: progression?.xpDelta ?? 0,
          })
          // A recurring completion creates its next occurrence in the same
          // mutation. Refresh the server view so that new task is available
          // immediately instead of appearing only after a later navigation.
          router.refresh()
        } else {
          toast.error(result.error.message)
          setAnnouncement(
            `${quest.title} was not completed. The task was restored to the list.`,
          )
          router.refresh()
        }
      } catch {
        toast.error("The task could not be completed. Refresh and retry.")
        setAnnouncement(
          `${quest.title} was not completed. The task was restored to the list.`,
        )
        router.refresh()
      }
    })
  }

  function siblingQuests(quest: QuestListEntry) {
    return optimisticQuests.filter(
      ({ parentTaskId }) => parentTaskId === quest.parentTaskId,
    )
  }

  function moveQuest(sourceId: string, targetId: string) {
    if (!canReorder || reorderPending || sourceId === targetId) return

    const source = optimisticQuests.find(({ id }) => id === sourceId)
    const target = optimisticQuests.find(({ id }) => id === targetId)

    if (!source || !target || source.parentTaskId !== target.parentTaskId) {
      setAnnouncement("Tasks can only move within their current subtask level.")
      return
    }

    const sourceIndex = optimisticQuests.findIndex(({ id }) => id === sourceId)
    const targetIndex = optimisticQuests.findIndex(({ id }) => id === targetId)
    const previous = [...optimisticQuests]
    const next = [...optimisticQuests]
    const [moved] = next.splice(sourceIndex, 1)

    if (!moved) return
    next.splice(targetIndex, 0, moved)

    startReorder(async () => {
      applyOptimisticAction({ quests: next, type: "reorder" })
      setAnnouncement(`${source.title} moved. Saving order.`)

      try {
        const result = await reorderQuestsAction({
          quests: next.map(({ id, version }) => ({
            expectedVersion: version,
            questId: id,
          })),
        })

        if (result.ok) {
          toast.success("Task order saved")
          setAnnouncement(`${source.title} moved and its order was saved.`)
        } else {
          applyOptimisticAction({ quests: previous, type: "reorder" })
          toast.error(result.error.message)
          setAnnouncement(
            `${source.title} was not moved. The previous order was restored.`,
          )
          router.refresh()
        }
      } catch {
        applyOptimisticAction({ quests: previous, type: "reorder" })
        toast.error(
          "The task order could not be saved. The previous order was restored.",
        )
        setAnnouncement(
          `${source.title} was not moved. The previous order was restored.`,
        )
        router.refresh()
      }
    })
  }

  function moveQuestByOffset(quest: QuestListEntry, offset: -1 | 1) {
    const siblings = siblingQuests(quest)
    const index = siblings.findIndex(({ id }) => id === quest.id)
    const target = siblings[index + offset]

    if (target) moveQuest(quest.id, target.id)
  }

  function handleQuestKeyDown(
    event: KeyboardEvent<HTMLDivElement>,
    quest: QuestListEntry,
  ) {
    const target = event.target as HTMLElement
    const interactiveTarget = target.closest(
      "a, button, input, select, summary, textarea",
    )

    if (
      event.key.toLowerCase() !== "c" ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      interactiveTarget ||
      mode === "cleared" ||
      mode === "deleted" ||
      quest.optimistic
    ) {
      return
    }

    event.preventDefault()
    completeQuestOptimistically(quest)
  }

  if (optimisticQuests.length === 0) {
    if (mode === "active" && !emptyTitle) {
      return (
        <>
          {restoredTask ? (
            <TaskRestoredPopup
              onDismiss={() => setRestoredTask(null)}
              task={restoredTask}
            />
          ) : null}
          {permanentlyDeletedTask ? (
            <TaskDeletedPopup
              onDismiss={() => setPermanentlyDeletedTask(null)}
              task={permanentlyDeletedTask}
            />
          ) : null}
          <QuestFeedback announcement={announcement} />
        </>
      )
    }

    return (
      <>
        {restoredTask ? (
          <TaskRestoredPopup
            onDismiss={() => setRestoredTask(null)}
            task={restoredTask}
          />
        ) : null}
        {permanentlyDeletedTask ? (
          <TaskDeletedPopup
            onDismiss={() => setPermanentlyDeletedTask(null)}
            task={permanentlyDeletedTask}
          />
        ) : null}
        <QuestFeedback announcement={announcement} />
        {emptyTitle ? (
          <EmptyState
            description={emptyDescription ?? ""}
            icon={emptyIcon(mode)}
            title={emptyTitle}
            variant={mode === "deleted" ? "trash" : "default"}
          />
        ) : null}
      </>
    )
  }

  const questIds = new Set(optimisticQuests.map((quest) => quest.id))
  const parentsById = new Map(
    parentOptions?.map((parent) => [parent.id, parent]) ?? [],
  )
  const childrenByParent = new Map<string, QuestListEntry[]>()
  const roots: QuestListEntry[] = []

  for (const quest of optimisticQuests) {
    if (quest.parentTaskId && questIds.has(quest.parentTaskId)) {
      const siblings = childrenByParent.get(quest.parentTaskId) ?? []
      siblings.push(quest)
      childrenByParent.set(quest.parentTaskId, siblings)
    } else {
      roots.push(quest)
    }
  }

  // Keep whole subtask trees together. The full order stays available for saving.
  const shownRoots = reorderable ? roots.slice(0, rootLimit) : roots

  function renderQuest(quest: QuestListEntry) {
    const children = childrenByParent.get(quest.id) ?? []
    const siblings = quest.parentTaskId ? siblingQuests(quest) : shownRoots
    const siblingIndex = siblings.findIndex(({ id }) => id === quest.id)

    return (
      <div
        data-quest-order-id={quest.id}
        key={quest.id}
        onPointerUp={() => {
          const sourceId = draggedQuestIdRef.current
          if (sourceId) moveQuest(sourceId, quest.id)
          draggedQuestIdRef.current = null
          setDraggedQuestId(null)
        }}
        onKeyDown={(event) => handleQuestKeyDown(event, quest)}
        role="listitem"
        tabIndex={quest.optimistic ? undefined : 0}
      >
        <div className="grid gap-4">
          <QuestCard
            attachments={attachmentsByQuest[quest.id] ?? []}
            canMoveDown={siblingIndex < siblings.length - 1}
            canMoveUp={siblingIndex > 0}
            completionPending={completionPending || reorderPending}
            depth={actualQuestDepth(quest, parentsById)}
            dragged={draggedQuestId === quest.id}
            gates={gates}
            labels={labels}
            mode={mode}
            onComplete={completeQuestOptimistically}
            onMoveDown={() => moveQuestByOffset(quest, 1)}
            onMoveUp={() => moveQuestByOffset(quest, -1)}
            onOrderPointerDown={() => {
              draggedQuestIdRef.current = quest.id
              setDraggedQuestId(quest.id)
            }}
            onPermanentlyDeleted={setPermanentlyDeletedTask}
            onRestored={setRestoredTask}
            quest={quest}
            referenceNow={referenceNow}
            reorderable={canReorder && siblings.length > 1}
            storageAvailable={storageAvailable}
            timezone={timezone}
          />
          {children.length > 0 ? (
            <div className="grid gap-4 border-border-soft pl-4" role="list">
              {children.map(renderQuest)}
            </div>
          ) : null}
        </div>
      </div>
    )
  }

  return (
    <>
      {restoredTask ? (
        <TaskRestoredPopup
          onDismiss={() => setRestoredTask(null)}
          task={restoredTask}
        />
      ) : null}
      {permanentlyDeletedTask ? (
        <TaskDeletedPopup
          onDismiss={() => setPermanentlyDeletedTask(null)}
          task={permanentlyDeletedTask}
        />
      ) : null}
      <QuestFeedback announcement={announcement} />
      {mode === "deleted" ? (
        <TrashGroups
          referenceNow={referenceNow}
          renderQuest={renderQuest}
          roots={roots}
          timezone={timezone}
        />
      ) : (
        <div
          aria-busy={completionPending || reorderPending}
          className="grid gap-4"
          role="list"
        >
          {shownRoots.map(renderQuest)}
        </div>
      )}
      {shownRoots.length < roots.length && (
        <Button
          variant="outline"
          type="button"
          onClick={() => setRootLimit((limit) => limit + questPageSize)}
        >
          Show more tasks
        </Button>
      )}
    </>
  )
}

/**
 * Trash in two groups: what was deleted today, which can still be restored
 * with a new time, and what is past its restore day and can only be removed.
 */
function TrashGroups({
  referenceNow,
  renderQuest,
  roots,
  timezone,
}: Readonly<{
  referenceNow: string
  renderQuest: (quest: QuestListEntry) => ReactNode
  roots: readonly QuestListEntry[]
  timezone: string
}>) {
  const today = roots.filter((quest) =>
    canRestoreTrashedTask(quest.deletedAt, referenceNow, timezone),
  )
  const earlier = roots.filter((quest) => !today.includes(quest))
  const groups = [
    {
      id: "today",
      note: "Restore before midnight",
      quests: today,
      title: "Deleted today",
    },
    {
      id: "earlier",
      note: "Restore window closed",
      quests: earlier,
      title: "Earlier",
    },
  ].filter((group) => group.quests.length > 0)

  return (
    <div className="trash-groups">
      {groups.map((group) => (
        <section
          aria-labelledby={`trash-${group.id}`}
          className="trash-group"
          key={group.id}
        >
          <div className="trash-group__header">
            <h2 className="trash-group__title" id={`trash-${group.id}`}>
              {group.title}
            </h2>
            <span className="trash-group__count">{group.quests.length}</span>
            <p className="trash-group__note">
              {group.id === "today" && <Clock3 aria-hidden="true" size={14} />}
              {group.note}
            </p>
          </div>
          <div className="trash-group__list" role="list">
            {group.quests.map(renderQuest)}
          </div>
        </section>
      ))}
      <p className="trash-groups__retention">
        <Info aria-hidden="true" size={14} /> Tasks are permanently deleted
        after 30 days.
      </p>
    </div>
  )
}
