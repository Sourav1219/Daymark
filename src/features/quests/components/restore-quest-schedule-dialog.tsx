"use client"

import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"
import {
  ArchiveRestore,
  CalendarClock,
  Check,
  Clock3,
  Flag,
  SlidersHorizontal,
  Undo2,
  X,
} from "lucide-react"
import { toast } from "sonner"

import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  classifyQuestAction,
  restoreQuestWithScheduleAction,
  rescheduleMissedQuestAction,
  softDeleteQuestAction,
  type QuestTransitionInput,
} from "@/features/quests/application/actions"
import {
  typeLabels,
  type TaskType,
} from "@/features/quests/domain/classification"
import type { QuestPriority } from "@/features/quests/domain/types"
import { CompactSelect } from "@/features/quests/components/quest-form-fields"
import type { RestoredTaskNotice } from "@/features/quests/components/task-restored-popup"
import { QuestDatePicker } from "@/features/quests/components/quest-date-picker"
import { useSheetDismiss } from "@/features/quests/components/use-sheet-dismiss"
import {
  durationLabel,
  TimeBox,
  timelineParts,
  useScheduleRange,
} from "@/features/quests/components/schedule-range"
import {
  addDaysToLocalDate,
  formatZonedLocalInput,
  parseZonedLocalDateTime,
  timezoneAbbreviation,
} from "@/features/reminders/domain/timezone"
import { fitTaskViewport } from "@/features/today/components/fit-task-viewport"
import { useTaskSheetSteps } from "@/features/today/components/use-task-sheet-steps"
import "@/app/styles/new-task-sheet.css"

import { restoreToHomeMotion } from "@/features/today/components/restore-to-home-motion"
import {
  BackInTrash,
  prepareRestoreUndo,
} from "@/features/today/components/task-trash-notice"
import trashStyles from "@/features/today/components/task-trash-notice.module.css"
import { cn } from "@/lib/utils"

const restoreToastDurationMs = 4_000
const restorePill = cn("restore-home-confirmation", trashStyles.pill)

function RestoreConfirmation({
  input,
  toastId,
}: {
  input: QuestTransitionInput
  toastId: string | number
}) {
  const [pending, startUndo] = useTransition()

  function undo() {
    if (pending) return
    const capture = prepareRestoreUndo(input.questId)
    startUndo(async () => {
      try {
        const result = await softDeleteQuestAction(input)
        if (!result.ok) {
          toast.dismiss(toastId)
          toast.error(result.error.message)
          return
        }
        const snapshot = capture?.()
        toast.custom(() => <BackInTrash snapshot={snapshot} />, {
          id: toastId,
          duration: snapshot ? 2600 : 1600,
          closeButton: false,
        })
      } catch {
        toast.dismiss(toastId)
        toast.error("Couldn’t confirm Undo. Refresh to check the task.")
      }
    })
  }

  return (
    <div className={restorePill}>
      <Check aria-hidden="true" />
      <span role="status">{pending ? "Moving…" : "Task restored"}</span>
      <button type="button" disabled={pending} onClick={undo}>
        Undo
      </button>
    </div>
  )
}

const priorityOptions: readonly Readonly<{
  label: string
  value: QuestPriority
}>[] = [
  { label: "Low", value: "low" },
  { label: "Medium", value: "medium" },
  { label: "High", value: "high" },
  { label: "Critical", value: "critical" },
]

/** The task's own details, offered behind "Edit task". */
export type RescheduleTaskDetails = Readonly<{
  customType?: string | null | undefined
  priority: QuestPriority
  taskType?: TaskType | null | undefined
}>

/** Where the task was, so a late-night reschedule can keep its time. */
type OriginalWindow = Readonly<{
  dueAt?: string | null | undefined
  startAt?: string | null | undefined
}>

/** The task's own length in minutes (5 min to 12 hr), or an hour. */
function originalLength(original: OriginalWindow) {
  if (!original.startAt || !original.dueAt) return 60
  const minutes = Math.round(
    (Date.parse(original.dueAt) - Date.parse(original.startAt)) / 60_000,
  )
  return Number.isFinite(minutes) ? Math.min(12 * 60, Math.max(5, minutes)) : 60
}

/** Whole minutes from `nowMs` to the end of the day (23:59) in `timezone`. */
function minutesLeftToday(nowMs: number, timezone: string) {
  const today = formatZonedLocalInput(new Date(nowMs), timezone).slice(0, 10)
  const end = parseZonedLocalDateTime(`${today}T23:59`, timezone)
  return end ? Math.max(0, Math.floor((end.getTime() - nowMs) / 60_000)) : 0
}

/** Under this many minutes left, restoring suggests Anytime today. */
const restoreAnytimeUnderMinutes = 30

/** "Was due 4:00 PM", or "Was due Sat 5 Dec, 4:00 PM" on another day. */
function wasDueLabel(dueAt: string, nowMs: number, timezone: string) {
  const due = new Date(dueAt)
  const time = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(due)
  const sameDay =
    formatZonedLocalInput(due, timezone).slice(0, 10) ===
    formatZonedLocalInput(new Date(nowMs), timezone).slice(0, 10)
  if (sameDay) return `Was due ${time}`
  const day = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: timezone,
    weekday: "short",
  }).format(due)
  return `Was due ${day}, ${time}`
}

/** Less than this left in the day, a reschedule suggests tomorrow. */
const lateInDayMs = 60 * 60_000

/**
 * Tomorrow, at the task's own time of day and length: what a late-night
 * reschedule usually means. Without times it suggests 9:00 for an hour.
 */
function tomorrowAtUsualTime(
  fixedDate: string,
  original: OriginalWindow,
  timezone: string,
) {
  const start = original.startAt ? new Date(original.startAt) : null
  const due = original.dueAt ? new Date(original.dueAt) : null
  const length =
    start && due
      ? Math.min(
          12 * 60,
          Math.max(5, Math.round((due.getTime() - start.getTime()) / 60_000)),
        )
      : 60
  const anchor =
    start ?? (due ? new Date(due.getTime() - length * 60_000) : null)
  const time = anchor
    ? timelineParts(formatZonedLocalInput(anchor, timezone)).time
    : "09:00"
  const startAt = `${addDaysToLocalDate(fixedDate, 1)}T${time}`
  const startInstant = parseZonedLocalDateTime(startAt, timezone)
  return {
    dueAt: startInstant
      ? formatZonedLocalInput(
          new Date(startInstant.getTime() + length * 60_000),
          timezone,
        )
      : startAt,
    startAt,
  }
}

function initialTimeline(
  referenceNow: string,
  timezone: string,
  sameDayOnly: boolean,
  original: OriginalWindow = {},
) {
  const reference = new Date(referenceNow)
  const referenceLocal = formatZonedLocalInput(reference, timezone)
  const fixedDate = timelineParts(referenceLocal).date
  const minimum = formatZonedLocalInput(
    new Date((Math.floor(reference.getTime() / 60_000) + 1) * 60_000),
    timezone,
  )
  const dayEnd = `${fixedDate}T23:59`
  const maxSameDayStart = `${fixedDate}T23:58`

  if (sameDayOnly && minimum > maxSameDayStart) {
    return { dueAt: "", startAt: "" }
  }

  const dayEndInstant = parseZonedLocalDateTime(dayEnd, timezone)
  if (
    !sameDayOnly &&
    dayEndInstant &&
    dayEndInstant.getTime() - reference.getTime() < lateInDayMs
  ) {
    return tomorrowAtUsualTime(fixedDate, original, timezone)
  }

  const start = new Date(
    Math.ceil((reference.getTime() + 1) / 900_000) * 900_000,
  )
  const roundedStart = formatZonedLocalInput(start, timezone)
  const startAt =
    sameDayOnly && roundedStart > maxSameDayStart
      ? minimum > maxSameDayStart
        ? maxSameDayStart
        : minimum
      : roundedStart
  const suggestedDue = formatZonedLocalInput(
    new Date(
      (parseZonedLocalDateTime(startAt, timezone) ?? start).getTime() +
        originalLength(original) * 60_000,
    ),
    timezone,
  )

  return {
    dueAt: sameDayOnly && suggestedDue > dayEnd ? dayEnd : suggestedDue,
    startAt,
  }
}

export function RestoreQuestScheduleDialog({
  details,
  input,
  mode = "restore",
  onRestored,
  original,
  recurring = false,
  referenceNow: referenceNowProp,
  timezone,
  title,
  triggerClassName,
  triggerIcon,
  triggerLabel,
}: Readonly<{
  /** Rescheduling: the task's priority and type, editable on request. */
  details?: RescheduleTaskDetails | undefined
  input: QuestTransitionInput
  mode?: "restore" | "reschedule"
  onRestored: (task: RestoredTaskNotice) => void
  /** The task's previous times, for a late-night suggestion. */
  original?: OriginalWindow | undefined
  /** Repeating tasks keep a time, so Anytime is not offered. */
  recurring?: boolean | undefined
  referenceNow?: string | undefined
  timezone: string
  title: string
  triggerClassName?: string | undefined
  /** The trigger's text, in place of "Reschedule" / "Restore Task". */
  triggerIcon?: ReactNode
  triggerLabel?: ReactNode
}>) {
  const router = useRouter()
  const sameDayOnly = mode === "restore"
  const isTest = process.env.NODE_ENV === "test"
  const [open, setOpen] = useState(false)
  const [nowMs, setNowMs] = useState(() =>
    isTest && referenceNowProp
      ? new Date(referenceNowProp).getTime()
      : Date.now(),
  )

  useEffect(() => {
    if (!open) return
    if (isTest && referenceNowProp) return

    const timer = setInterval(() => setNowMs(Date.now()), 5_000)
    return () => clearInterval(timer)
  }, [open, isTest, referenceNowProp])

  const effectiveReferenceNow =
    isTest && referenceNowProp
      ? referenceNowProp
      : new Date(nowMs).toISOString()
  const [timeline, setTimeline] = useState(() =>
    initialTimeline(effectiveReferenceNow, timezone, sameDayOnly, original),
  )
  // Rescheduling only: no set time, and the task's details on request.
  // Restoring: Anytime today is always offered (restored tasks don't
  // repeat), and suggested when the day is nearly over.
  const offerAnytime = sameDayOnly || !recurring
  const lateForRestore = (atMs: number) =>
    sameDayOnly && minutesLeftToday(atMs, timezone) < restoreAnytimeUnderMinutes
  const [anytime, setAnytime] = useState(() => lateForRestore(nowMs))
  const [priority, setPriority] = useState<QuestPriority>(
    details?.priority ?? "medium",
  )
  const [taskType, setTaskType] = useState<TaskType | "">(
    details?.taskType ?? "",
  )
  const detailsChanged = Boolean(
    details &&
    (priority !== details.priority ||
      (taskType !== "" && taskType !== (details.taskType ?? ""))),
  )
  const [pickerPortal, setPickerPortal] = useState<HTMLElement | null>(null)
  const pullUpRef = useRef<(() => void) | undefined>(undefined)
  const [isPending, startTransition] = useTransition()
  const { dismiss, leaveThen, sheetProps } = useSheetDismiss({
    disabled: isPending,
    dragFrom: sameDayOnly ? undefined : ".restore-schedule-dialog__header",
    onClose: () => setOpen(false),
    onPullUp: sameDayOnly ? undefined : () => pullUpRef.current?.(),
    open,
  })
  const mobileViewport =
    typeof document !== "undefined"
      ? document.getElementById("app-device-viewport")
      : null
  // Pickers open over the whole app frame, not inside this short sheet,
  // so their calendars and time lists are never squeezed.
  const pickerHost = mobileViewport ?? pickerPortal
  const zoneLabel = timezoneAbbreviation(timezone)
  const referenceTime = nowMs
  const minimum = formatZonedLocalInput(
    new Date((Math.floor(referenceTime / 60_000) + 1) * 60_000),
    timezone,
  )
  const fixedDate = timelineParts(
    formatZonedLocalInput(new Date(referenceTime), timezone),
  ).date
  const maxSameDayStart = `${fixedDate}T23:58`
  const scheduleClosed = sameDayOnly && minimum > maxSameDayStart
  const outsideRestoreDay =
    sameDayOnly &&
    (timelineParts(timeline.startAt).date !== fixedDate ||
      timelineParts(timeline.dueAt).date !== fixedDate)
  const invalidOrder = Boolean(
    timeline.startAt && timeline.dueAt && timeline.dueAt <= timeline.startAt,
  )
  const elapsed = timeline.startAt < minimum || timeline.dueAt < minimum
  const invalid =
    !anytime &&
    (!timeline.startAt ||
      !timeline.dueAt ||
      invalidOrder ||
      elapsed ||
      outsideRestoreDay ||
      scheduleClosed)
  const {
    chooseDay,
    commitDue,
    commitStart,
    day,
    dueNextDay,
    dueParts,
    flipDue,
    flipStart,
    startParts,
    tomorrow,
  } = useScheduleRange({
    fixedDate,
    minimum,
    sameDayOnly,
    setTimeline,
    timeline,
    timezone,
  })
  const startInvalid = Boolean(timeline.startAt) && timeline.startAt < minimum
  const dueInvalid =
    invalidOrder || (Boolean(timeline.dueAt) && timeline.dueAt < minimum)

  function restoreWithTimeline(event: React.MouseEvent<HTMLButtonElement>) {
    if (invalid || isPending) return
    const source = event.currentTarget.getBoundingClientRect()

    startTransition(async () => {
      let restoringToast: number | string | undefined
      let loadingTimer: number | undefined

      function showRestoreError(message: string) {
        if (restoringToast === undefined) {
          toast.error(message)
          return
        }
        toast.error(message, {
          duration: restoreToastDurationMs,
          id: restoringToast,
        })
      }

      try {
        // Changed priority or type is saved first; the new time then goes
        // on top of that version.
        let expectedVersion = input.expectedVersion
        if (mode === "reschedule" && detailsChanged && details) {
          const classified = await classifyQuestAction({
            expectedVersion,
            questId: input.questId,
            ...(priority !== details.priority ? { priority } : {}),
            ...(taskType !== "" && taskType !== (details.taskType ?? "")
              ? { taskType }
              : {}),
          })
          if (!classified.ok) {
            showRestoreError(classified.error.message)
            return
          }
          expectedVersion = classified.data.version
        }
        const restoreRequest = (
          mode === "reschedule"
            ? rescheduleMissedQuestAction
            : restoreQuestWithScheduleAction
        )({
          ...input,
          expectedVersion,
          ...(anytime ? { dueAt: "", startAt: "" } : timeline),
        })

        if (mode === "restore") {
          loadingTimer = window.setTimeout(() => {
            restoringToast = toast.loading("Restoring task…")
          }, 500)
          // Step off the sheet's history entry first, so the replace
          // lands on this page's entry and not on the sheet's.
          leaveThen(() => router.replace("/today"))
          setOpen(false)
        }

        const result = await restoreRequest

        if (!result.ok) {
          showRestoreError(result.error.message)
          return
        }

        if (mode === "restore") {
          if (restoringToast !== undefined) toast.dismiss(restoringToast)
          const { id, version } = result.data
          restoreToHomeMotion(id, source, () => {
            toast.custom(
              (toastId) => (
                <RestoreConfirmation
                  input={{ questId: id, expectedVersion: version }}
                  toastId={toastId}
                />
              ),
              { duration: 5_000, closeButton: false },
            )
          })
          router.refresh()
          return
        }

        leaveThen(() => router.refresh())
        setOpen(false)
        onRestored({ id: result.data.id, title })
      } catch {
        showRestoreError(
          "The task could not be restored. It is still in Trash.",
        )
      } finally {
        window.clearTimeout(loadingTimer)
      }
    })
  }

  const taskSummary = (
    <>
      <p className="restore-schedule-dialog__task">
        <span
          aria-hidden="true"
          className="restore-schedule-dialog__task-mark"
          data-mode={mode}
        >
          {sameDayOnly && <Undo2 size={19} />}
        </span>
        <span className="restore-schedule-dialog__task-name">{title}</span>
      </p>
      {original?.dueAt ? (
        <p className="restore-schedule-dialog__was-due">
          {wasDueLabel(original.dueAt, nowMs, timezone)}
        </p>
      ) : null}
    </>
  )

  return (
    <AlertDialog
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          if (sameDayOnly) router.prefetch("/today")
          const freshNow =
            isTest && referenceNowProp
              ? new Date(referenceNowProp).getTime()
              : Date.now()
          setNowMs(freshNow)
          setTimeline(
            initialTimeline(
              isTest && referenceNowProp
                ? referenceNowProp
                : new Date(freshNow).toISOString(),
              timezone,
              sameDayOnly,
              original,
            ),
          )
          setAnytime(lateForRestore(freshNow))
          setPriority(details?.priority ?? "medium")
          setTaskType(details?.taskType ?? "")
        }
        if (nextOpen || !isPending) setOpen(nextOpen)
      }}
      open={open}
    >
      <AlertDialogTrigger asChild>
        <Button
          className={cn(
            "restore-schedule-dialog__trigger",
            mode === "reschedule"
              ? "restore-schedule-dialog__trigger--reschedule"
              : "restore-schedule-dialog__trigger--restore",
            triggerClassName,
          )}
          variant="outline"
        >
          {triggerIcon ??
            (mode === "reschedule" ? (
              <CalendarClock aria-hidden="true" />
            ) : (
              <ArchiveRestore aria-hidden="true" />
            ))}
          {triggerLabel ??
            (mode === "reschedule" ? "Reschedule" : "Restore Task")}
        </Button>
      </AlertDialogTrigger>
      {sameDayOnly ? (
        <AlertDialogContent
          className="restore-schedule-dialog"
          data-mode={mode}
          data-restoring={isPending}
          disableDefaultOverlayBlur
          onOverlayClick={() => {
            if (!isPending) dismiss(pickerPortal)
          }}
          overlayClassName="restore-schedule-dialog__overlay"
          placement="viewport"
          portalContainer={mobileViewport}
          ref={setPickerPortal}
          {...sheetProps}
        >
          <AlertDialogHeader className="restore-schedule-dialog__header">
            <AlertDialogTitle>Restore for today</AlertDialogTitle>
            {taskSummary}
            <AlertDialogDescription className="sr-only">
              Pick a time before midnight, or restore it as Anytime today.
            </AlertDialogDescription>
          </AlertDialogHeader>

          <div className="restore-schedule-dialog__fields">
            <div
              aria-label="When"
              className="restore-schedule-dialog__days glide-track"
              data-count={2}
              role="group"
            >
              <button
                aria-pressed={!anytime}
                disabled={scheduleClosed}
                onClick={() => setAnytime(false)}
                type="button"
              >
                Pick a time
              </button>
              <button
                aria-pressed={anytime}
                onClick={() => setAnytime(true)}
                type="button"
              >
                Anytime today
              </button>
            </div>

            {anytime ? (
              <p aria-live="polite" className="restore-schedule-dialog__note">
                No set time. Finish it by midnight, or it counts as missed.
              </p>
            ) : (
              <>
                <div className="restore-schedule-dialog__times">
                  <TimeBox
                    ariaLabel={`Start time · ${zoneLabel}`}
                    caption="From"
                    id={`restore-${input.questId}-start-time`}
                    invalid={startInvalid || scheduleClosed}
                    onCommit={commitStart}
                    onMeridiem={flipStart}
                    value={startParts.time}
                  />
                  <span
                    aria-hidden="true"
                    className="restore-schedule-dialog__arrow"
                  >
                    →
                  </span>
                  <TimeBox
                    ariaLabel={`Due time · ${zoneLabel}`}
                    caption="To"
                    nextDay={dueNextDay}
                    id={`restore-${input.questId}-due-time`}
                    invalid={dueInvalid}
                    onCommit={commitDue}
                    onMeridiem={flipDue}
                    value={dueParts.time}
                  />
                </div>

                <p
                  aria-live="polite"
                  className="restore-schedule-dialog__note"
                  data-error={
                    invalidOrder ||
                    elapsed ||
                    outsideRestoreDay ||
                    scheduleClosed
                  }
                >
                  <Clock3 aria-hidden="true" size={15} />
                  {scheduleClosed
                    ? "No time left today. Restore it as Anytime today."
                    : outsideRestoreDay
                      ? "The restored task must start and finish today."
                      : invalidOrder
                        ? "To must be after From."
                        : elapsed
                          ? "Pick a time later than now."
                          : [
                              minutesLeftToday(nowMs, timezone) <
                              restoreAnytimeUnderMinutes
                                ? `Only ${minutesLeftToday(nowMs, timezone)} min left today`
                                : null,
                              durationLabel(
                                timeline.startAt,
                                timeline.dueAt,
                                timezone,
                              ),
                              dueNextDay ? "ends next day" : null,
                              `before midnight, ${zoneLabel}`,
                            ]
                              .filter(Boolean)
                              .join(" · ")}
                </p>
              </>
            )}
          </div>

          <AlertDialogFooter className="restore-schedule-dialog__footer">
            <AlertDialogCancel
              className="restore-schedule-dialog__cancel"
              disabled={isPending}
            >
              Cancel
            </AlertDialogCancel>
            <Button
              className="restore-schedule-dialog__submit"
              disabled={invalid || isPending}
              onClick={restoreWithTimeline}
            >
              <Undo2 aria-hidden="true" />
              {isPending ? "Saving…" : "Restore to Home"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      ) : open ? (
        <RescheduleSheetContent
          details={details}
          dismiss={dismiss}
          footer={
            <AlertDialogFooter className="restore-schedule-dialog__footer">
              <Button
                className="restore-schedule-dialog__submit"
                disabled={invalid || isPending}
                onClick={restoreWithTimeline}
              >
                <CalendarClock aria-hidden="true" />
                {isPending ? "Saving…" : "Reschedule task"}
              </Button>
            </AlertDialogFooter>
          }
          isPending={isPending}
          mobileViewport={mobileViewport}
          onPortalRef={setPickerPortal}
          pickerPortal={pickerPortal}
          priority={priority}
          pullUpRef={pullUpRef}
          questId={input.questId}
          setPriority={setPriority}
          setTaskType={setTaskType}
          sheetProps={sheetProps}
          taskSummary={taskSummary}
          taskType={taskType}
        >
          <div
            aria-label="Day"
            className="restore-schedule-dialog__days quest-when__days glide-track"
            data-count={offerAnytime ? 4 : 3}
            role="group"
          >
            <button
              aria-pressed={!anytime && day === fixedDate}
              onClick={() => {
                setAnytime(false)
                chooseDay(fixedDate)
              }}
              type="button"
            >
              Today
            </button>
            <button
              aria-pressed={!anytime && day === tomorrow}
              onClick={() => {
                setAnytime(false)
                chooseDay(tomorrow)
              }}
              type="button"
            >
              Tomorrow
            </button>
            <span
              className="restore-schedule-dialog__day-pick"
              data-selected={!anytime && day !== fixedDate && day !== tomorrow}
            >
              <QuestDatePicker
                ariaLabel={`Pick a date · ${zoneLabel}`}
                id={`restore-${input.questId}-date`}
                minDate={fixedDate}
                onChange={(date) => {
                  setAnytime(false)
                  chooseDay(date)
                }}
                placeholder={offerAnytime ? "Date" : "Pick date"}
                portalContainer={pickerHost}
                value={
                  !anytime && day !== fixedDate && day !== tomorrow ? day : ""
                }
              />
            </span>
            {offerAnytime ? (
              <button
                aria-pressed={anytime}
                onClick={() => setAnytime(true)}
                type="button"
              >
                Anytime
              </button>
            ) : null}
          </div>

          {anytime ? (
            <p aria-live="polite" className="restore-schedule-dialog__note">
              No set time. It stays on your day until it&apos;s done.
            </p>
          ) : (
            <>
              <div className="restore-schedule-dialog__times">
                <TimeBox
                  ariaLabel={`Start time · ${zoneLabel}`}
                  caption="From"
                  id={`restore-${input.questId}-start-time`}
                  invalid={startInvalid}
                  onCommit={commitStart}
                  onMeridiem={flipStart}
                  value={startParts.time}
                />
                <span
                  aria-hidden="true"
                  className="restore-schedule-dialog__arrow"
                >
                  →
                </span>
                <TimeBox
                  ariaLabel={`Due time · ${zoneLabel}`}
                  caption="To"
                  nextDay={dueNextDay}
                  id={`restore-${input.questId}-due-time`}
                  invalid={dueInvalid}
                  onCommit={commitDue}
                  onMeridiem={flipDue}
                  value={dueParts.time}
                />
              </div>

              <p
                aria-live="polite"
                className="restore-schedule-dialog__note"
                data-error={invalidOrder || elapsed}
              >
                {invalidOrder
                  ? "To must be after From."
                  : elapsed
                    ? "Pick a time later than now."
                    : [
                        durationLabel(
                          timeline.startAt,
                          timeline.dueAt,
                          timezone,
                        ),
                        dueNextDay ? "ends next day" : null,
                        `times in ${zoneLabel}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
              </p>
            </>
          )}
        </RescheduleSheetContent>
      ) : null}
    </AlertDialog>
  )
}

/** Mounted only while Reschedule is open so it shares Edit task's 2 -> 3
 * opening workflow and resets cleanly on every open. */
function RescheduleSheetContent({
  children,
  details,
  dismiss,
  footer,
  isPending,
  mobileViewport,
  onPortalRef,
  pickerPortal,
  priority,
  pullUpRef,
  questId,
  setPriority,
  setTaskType,
  sheetProps,
  taskSummary,
  taskType,
}: Readonly<{
  children: ReactNode
  details?: RescheduleTaskDetails | undefined
  dismiss: (sheet: HTMLElement | null) => void
  footer: ReactNode
  isPending: boolean
  mobileViewport: HTMLElement | null
  onPortalRef: (node: HTMLElement | null) => void
  pickerPortal: HTMLElement | null
  priority: QuestPriority
  pullUpRef: { current: (() => void) | undefined }
  questId: string
  setPriority: (value: QuestPriority) => void
  setTaskType: (value: TaskType | "") => void
  sheetProps: Pick<
    ComponentProps<typeof AlertDialogContent>,
    "onPointerCancel" | "onPointerDown" | "onPointerMove" | "onPointerUp"
  >
  taskSummary: ReactNode
  taskType: TaskType | ""
}>) {
  const { step, sheetRef, advance, onClick, onScroll } = useTaskSheetSteps(
    2,
    true,
  )

  useEffect(() => {
    pullUpRef.current = step < 3 ? () => advance(3) : undefined
    return () => {
      pullUpRef.current = undefined
    }
  }, [advance, pullUpRef, step])

  return (
    <AlertDialogContent
      className="restore-schedule-dialog today-sheet"
      data-mode="reschedule"
      data-restoring={false}
      data-step={step}
      disableDefaultOverlayBlur
      onOverlayClick={() => {
        if (!isPending) dismiss(pickerPortal)
      }}
      overlayClassName="restore-schedule-dialog__overlay today-sheet__overlay"
      placement="viewport"
      portalContainer={mobileViewport}
      ref={(node) => {
        sheetRef.current = node
        onPortalRef(node)
      }}
      {...sheetProps}
    >
      <AlertDialogHeader className="restore-schedule-dialog__header">
        <AlertDialogTitle>Reschedule task</AlertDialogTitle>
        <AlertDialogDescription className="restore-schedule-dialog__subtitle">
          Choose a day or keep it flexible.
        </AlertDialogDescription>
        <AlertDialogCancel asChild disabled={isPending}>
          <button
            aria-label="Close reschedule editor"
            className="task-editor__close"
            onClick={(event) => {
              event.preventDefault()
              dismiss(pickerPortal)
            }}
            type="button"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </AlertDialogCancel>
      </AlertDialogHeader>

      <div
        className="restore-schedule-dialog__fields"
        ref={fitTaskViewport}
        onClick={onClick}
        onScroll={onScroll}
      >
        <div className="reschedule-task-summary">{taskSummary}</div>
        <span className="reschedule-when-label" aria-hidden="true">
          When
        </span>
        {children}
        {details && (
          <div className="quest-create-card reschedule-options">
            <details className="quest-fields__advanced">
              <summary>
                <span>More options</span>
                <small>
                  <SlidersHorizontal size={16} aria-hidden="true" /> Priority,
                  type
                </small>
              </summary>
              <div className="quest-pair quest-fields__advanced-body restore-schedule-dialog__details">
                <CompactSelect
                  display={
                    <span data-priority={priority}>
                      <Flag size={15} aria-hidden="true" />
                      {priorityOptions.find((item) => item.value === priority)
                        ?.label ?? "Medium"}
                    </span>
                  }
                  id={`restore-${questId}-priority`}
                  label="Priority"
                  name="priority"
                  onChange={(value) => setPriority(value as QuestPriority)}
                  value={priority}
                >
                  {priorityOptions.map((item) => (
                    <option key={item.value} value={item.value}>
                      {item.label}
                    </option>
                  ))}
                </CompactSelect>
                <CompactSelect
                  display={
                    taskType ? (
                      <span data-type={taskType}>
                        {(taskType === "custom" && details.customType) ||
                          typeLabels[taskType]}
                      </span>
                    ) : (
                      <span data-empty="">No type</span>
                    )
                  }
                  id={`restore-${questId}-type`}
                  label="Type"
                  name="taskType"
                  onChange={(value) => setTaskType(value as TaskType | "")}
                  value={taskType}
                >
                  {taskType === "" ? <option value="">No type</option> : null}
                  <option value="personal">{typeLabels.personal}</option>
                  <option value="work">{typeLabels.work}</option>
                  <option value="study">{typeLabels.study}</option>
                  {details.taskType === "custom" ? (
                    <option value="custom">
                      {details.customType || typeLabels.custom}
                    </option>
                  ) : null}
                </CompactSelect>
              </div>
            </details>
          </div>
        )}
      </div>

      {footer}
    </AlertDialogContent>
  )
}
