"use client"

import { useEffect, useState } from "react"
import { Infinity as InfinityIcon } from "lucide-react"

import { QuestDatePicker } from "@/features/quests/components/quest-date-picker"
import {
  durationLabel,
  suggestedTimeline,
  TimeBox,
  useScheduleRange,
  type ScheduleTimeline,
} from "@/features/quests/components/schedule-range"
import {
  formatZonedLocalInput,
  timezoneAbbreviation,
} from "@/features/reminders/domain/timezone"

/**
 * When a new task happens: Today, Tomorrow, a picked date, or Anytime, then
 * From → To, as on the reschedule sheet. Anytime leaves the task without a
 * time. The chosen window travels in hidden startAt / dueAt fields; an
 * impossible one (To before From, or already past) is flagged so the form
 * holds back the save and the line under the times says what to fix.
 */
/** "Tue, 8 Dec" for a picked "YYYY-MM-DD", so the day never hides in a
 * narrow Date button. */
function pickedDayLabel(date: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    weekday: "short",
  })
    .format(new Date(`${date}T12:00:00Z`))
    .replace(/^(\w+) /u, "$1, ")
}

export function QuestWhenField({
  errors,
  existing,
  idPrefix,
  initialDate,
  inSheet = false,
  timezone,
}: Readonly<{
  existing?: ScheduleTimeline | undefined
  errors?: readonly string[] | undefined
  idPrefix: string
  initialDate?: string | undefined
  inSheet?: boolean
  timezone: string
}>) {
  const zoneLabel = timezoneAbbreviation(timezone)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const hasSchedule = Boolean(existing?.startAt || existing?.dueAt)
  const [scheduled, setScheduled] = useState(
    hasSchedule || Boolean(initialDate),
  )
  const [timeline, setTimeline] = useState<ScheduleTimeline>(() =>
    existing && hasSchedule
      ? existing
      : initialDate
        ? { startAt: `${initialDate}T09:00`, dueAt: `${initialDate}T10:00` }
        : suggestedTimeline(Date.now(), timezone),
  )

  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 5_000)
    return () => clearInterval(timer)
  }, [])

  const minimum = formatZonedLocalInput(
    new Date((Math.floor(nowMs / 60_000) + 1) * 60_000),
    timezone,
  )
  const fixedDate = minimum.slice(0, 10)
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
    setTimeline,
    timeline,
    timezone,
  })

  const invalidOrder = Boolean(
    timeline.startAt && timeline.dueAt && timeline.dueAt <= timeline.startAt,
  )
  // An ongoing task can retain its original start while its end changes.
  const elapsedStart = Boolean(
    timeline.startAt &&
    timeline.startAt !== existing?.startAt &&
    timeline.startAt < minimum,
  )
  const elapsed =
    elapsedStart || Boolean(timeline.dueAt && timeline.dueAt < minimum)
  const invalid = scheduled && (invalidOrder || elapsed)
  const startInvalid = scheduled && elapsedStart
  const dueInvalid =
    scheduled &&
    (invalidOrder || (Boolean(timeline.dueAt) && timeline.dueAt < minimum))
  const picked = scheduled && day !== fixedDate && day !== tomorrow

  /** Today keeps the chosen time if it is still ahead, else the next
   * quarter hour. */
  function pickToday() {
    setScheduled(true)
    const keep = `${fixedDate}T${startParts.time}`
    if (startParts.time && keep >= minimum) chooseDay(fixedDate)
    else setTimeline(suggestedTimeline(Date.now(), timezone))
  }

  function pickDay(date: string) {
    if (!date) return
    if (date === fixedDate) {
      pickToday()
      return
    }
    setScheduled(true)
    if (!timeline.startAt && timeline.dueAt) {
      setTimeline({ startAt: "", dueAt: date + "T" + dueParts.time })
    } else chooseDay(date)
  }

  const note = !scheduled
    ? "No set time. It stays on your day until it's done."
    : invalidOrder
      ? "To must be after From."
      : elapsed
        ? "Pick a time later than now."
        : [
            picked ? pickedDayLabel(day) : null,
            durationLabel(timeline.startAt, timeline.dueAt, timezone),
            dueNextDay ? "ends next day" : null,
            `times in ${zoneLabel}`,
          ]
            .filter(Boolean)
            .join(" · ")

  return (
    <fieldset className="quest-when">
      <legend className="quest-when__label">When</legend>
      <div
        aria-label="Day"
        className="restore-schedule-dialog__days quest-when__days glide-track"
        role="group"
      >
        <button
          aria-pressed={scheduled && day === fixedDate}
          onClick={pickToday}
          type="button"
        >
          Today
        </button>
        <button
          aria-pressed={scheduled && day === tomorrow}
          onClick={() => pickDay(tomorrow)}
          type="button"
        >
          Tomorrow
        </button>
        <span
          className="restore-schedule-dialog__day-pick"
          data-selected={picked}
        >
          <QuestDatePicker
            ariaLabel={`Pick a date · ${zoneLabel}`}
            id={`${idPrefix}-when-date`}
            minDate={fixedDate}
            onChange={pickDay}
            placeholder="Date"
            portalContainer={
              inSheet && typeof document !== "undefined"
                ? document.getElementById("app-device-viewport")
                : null
            }
            value={picked ? day : ""}
          />
        </span>
        <button
          aria-pressed={!scheduled}
          onClick={() => setScheduled(false)}
          type="button"
        >
          Anytime
        </button>
      </div>

      {scheduled ? (
        <div className="restore-schedule-dialog__times">
          <TimeBox
            ariaLabel={`Start time · ${zoneLabel}`}
            caption="From"
            id={`${idPrefix}-start-time`}
            invalid={startInvalid}
            onCommit={commitStart}
            onMeridiem={flipStart}
            value={startParts.time}
          />
          <span aria-hidden="true" className="restore-schedule-dialog__arrow">
            →
          </span>
          <TimeBox
            ariaLabel={`Due time · ${zoneLabel}`}
            caption="To"
            id={`${idPrefix}-due-time`}
            invalid={dueInvalid}
            nextDay={dueNextDay}
            onCommit={commitDue}
            onMeridiem={flipDue}
            value={dueParts.time}
          />
        </div>
      ) : null}

      <p
        aria-live="polite"
        className="restore-schedule-dialog__note quest-when__note"
        data-error={invalid}
      >
        {inSheet && !scheduled ? (
          <InfinityIcon aria-hidden="true" size={17} />
        ) : null}
        {note}
      </p>
      {errors?.[0] ? (
        <p className="text-xs leading-5 text-danger" role="alert">
          {errors[0]}
        </p>
      ) : null}

      <input
        name="startAt"
        type="hidden"
        value={scheduled ? timeline.startAt : ""}
      />
      <input
        name="dueAt"
        type="hidden"
        value={scheduled ? timeline.dueAt : ""}
      />
      {invalid ? (
        <input name="scheduleInvalid" type="hidden" value="1" />
      ) : null}
    </fieldset>
  )
}
