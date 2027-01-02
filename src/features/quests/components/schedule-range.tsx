"use client"

import { useState, type Dispatch, type SetStateAction } from "react"

import {
  hhmm,
  hourAs,
  parseTypedTime,
  twelveHour,
} from "@/features/quests/domain/typed-time"
import {
  addDaysToLocalDate,
  formatZonedLocalInput,
  parseZonedLocalDateTime,
} from "@/features/reminders/domain/timezone"
import { QuestTimePicker } from "./quest-time-picker"

/**
 * The Day + From → To scheduling shared by the reschedule sheet and the
 * New task form: typed times ("426", "4:26pm"), AM/PM guessed as the next
 * one still ahead, To keeping its length when From moves, and a To after
 * midnight landing on the next day.
 */
export type ScheduleTimeline = Readonly<{ dueAt: string; startAt: string }>

export function timelineParts(value: string) {
  const [date = "", time = ""] = value.split("T")
  return { date, time }
}

/** "45 min", "1 hr", "2 hr 30 min" between two local date-times. */
export function durationLabel(
  startAt: string,
  dueAt: string,
  timezone: string,
) {
  const start = parseZonedLocalDateTime(startAt, timezone)
  const due = parseZonedLocalDateTime(dueAt, timezone)
  if (!start || !due) return null
  const minutes = Math.round((due.getTime() - start.getTime()) / 60_000)
  if (minutes <= 0) return null
  const hours = Math.floor(minutes / 60)
  const rest = minutes % 60
  if (!hours) return `${rest} min`
  return rest ? `${hours} hr ${rest} min` : `${hours} hr`
}

/** The next quarter hour from now, and an hour after it. */
export function suggestedTimeline(
  referenceMs: number,
  timezone: string,
): ScheduleTimeline {
  const start = new Date(Math.ceil((referenceMs + 1) / 900_000) * 900_000)
  return {
    dueAt: formatZonedLocalInput(
      new Date(start.getTime() + 60 * 60_000),
      timezone,
    ),
    startAt: formatZonedLocalInput(start, timezone),
  }
}

export function useScheduleRange({
  fixedDate,
  minimum,
  sameDayOnly = false,
  setTimeline,
  timeline,
  timezone,
}: Readonly<{
  /** Today, in the schedule's time zone. */
  fixedDate: string
  /** The earliest allowed local date-time ("YYYY-MM-DDTHH:MM"). */
  minimum: string
  /** Restoring from Trash: start and finish today. */
  sameDayOnly?: boolean | undefined
  setTimeline: Dispatch<SetStateAction<ScheduleTimeline>>
  timeline: ScheduleTimeline
  timezone: string
}>) {
  const dayEnd = `${fixedDate}T23:59`
  const startParts = timelineParts(timeline.startAt)
  const dueParts = timelineParts(timeline.dueAt)
  const day = startParts.date || dueParts.date || fixedDate
  const tomorrow = addDaysToLocalDate(fixedDate, 1)
  const dueNextDay = Boolean(dueParts.date && dueParts.date > day)

  /** A local "YYYY-MM-DDTHH:MM" moved by some minutes, DST-safe. */
  function shift(local: string, minutes: number) {
    const instant = parseZonedLocalDateTime(local, timezone)
    return instant
      ? formatZonedLocalInput(
          new Date(instant.getTime() + minutes * 60_000),
          timezone,
        )
      : local
  }

  function minutesBetween(from: string, to: string) {
    const start = parseZonedLocalDateTime(from, timezone)
    const end = parseZonedLocalDateTime(to, timezone)
    return start && end
      ? Math.round((end.getTime() - start.getTime()) / 60_000)
      : 0
  }

  /** "To" keeps the same length when "From" moves (today only: not past
   * midnight). */
  function withStart(nextStart: string) {
    setTimeline((current) => {
      const length = minutesBetween(current.startAt, current.dueAt)
      const nextDue = shift(nextStart, length > 0 ? length : 60)
      // Restoring is today-only, so the end stops at midnight.
      return {
        dueAt: sameDayOnly && nextDue > dayEnd ? dayEnd : nextDue,
        startAt: nextStart,
      }
    })
  }

  /** A new day keeps the same From time and length. */
  function chooseDay(date: string) {
    if (!date || date === day) return
    withStart(`${date}T${startParts.time || "09:00"}`)
  }

  /** From: typed text, with AM/PM guessed as the next one still ahead. */
  function commitStart(text: string) {
    const typed = parseTypedTime(text)
    if (!typed) return
    let hour: number
    if (typed.twentyFourHour) hour = typed.hours
    else if (typed.meridiem) hour = hourAs(typed, typed.meridiem === "pm")
    else if (day === fixedDate) {
      const am = `${day}T${hhmm(hourAs(typed, false), typed.minutes)}`
      hour = am >= minimum ? hourAs(typed, false) : hourAs(typed, true)
    } else {
      hour = hourAs(typed, twelveHour(startParts.time || "09:00").pm)
    }
    withStart(`${day}T${hhmm(hour, typed.minutes)}`)
  }

  /** To: the earliest matching time after From that day. It moves to the
   * next day only for a morning time after an evening From (11:40 PM →
   * 12:40 AM), never when restoring; anything else before From is left
   * as typed so the form can say what to fix. */
  function commitDue(text: string) {
    const typed = parseTypedTime(text)
    if (!typed) return
    const hours = typed.twentyFourHour
      ? [typed.hours]
      : typed.meridiem
        ? [hourAs(typed, typed.meridiem === "pm")]
        : [hourAs(typed, false), hourAs(typed, true)]
    const sameDay = hours
      .map((hour) => `${day}T${hhmm(hour, typed.minutes)}`)
      .sort()
    const later = sameDay.find((value) => value > timeline.startAt)
    const startHour = Number(startParts.time.slice(0, 2))
    const morning = hours.filter((hour) => hour < 12)
    const nextDayMorning =
      !later && !sameDayOnly && startHour >= 12 && morning.length
        ? `${addDaysToLocalDate(day, 1)}T${hhmm(Math.min(...morning), typed.minutes)}`
        : null
    const dueAt = later ?? nextDayMorning ?? sameDay[sameDay.length - 1]
    if (dueAt) setTimeline((current) => ({ ...current, dueAt }))
  }

  function flipStart(pm: boolean) {
    if (!startParts.time) return
    const [hourText = "0", minuteText = "0"] = startParts.time.split(":")
    const hour = (Number(hourText) % 12) + (pm ? 12 : 0)
    withStart(`${day}T${hhmm(hour, Number(minuteText))}`)
  }

  function flipDue(pm: boolean) {
    if (!dueParts.time) return
    commitDue(`${twelveHour(dueParts.time).text}${pm ? "pm" : "am"}`)
  }

  return {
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
  }
}

/** One time field: a typed time, its AM/PM switch, and "+1" past midnight. */
export function TimeBox({
  ariaLabel,
  caption,
  id,
  invalid,
  nextDay = false,
  onCommit,
  onMeridiem,
  value,
}: Readonly<{
  ariaLabel: string
  caption: string
  id: string
  invalid: boolean
  /** The time falls on the following day (after midnight). */
  nextDay?: boolean
  onCommit: (text: string) => void
  onMeridiem: (pm: boolean) => void
  value: string
}>) {
  const [draft, setDraft] = useState<string | null>(null)
  const shown = value ? twelveHour(value) : null

  return (
    <div className="restore-schedule-dialog__time" data-invalid={invalid}>
      <div className="restore-schedule-dialog__time-head">
        <label className="restore-schedule-dialog__time-caption" htmlFor={id}>
          {caption}
        </label>
        <div
          aria-label={`${caption} AM or PM`}
          className="restore-schedule-dialog__meridiem"
          role="group"
        >
          <button
            aria-pressed={shown ? !shown.pm : false}
            disabled={!shown}
            onClick={() => onMeridiem(false)}
            type="button"
          >
            AM
          </button>
          <button
            aria-pressed={shown ? shown.pm : false}
            disabled={!shown}
            onClick={() => onMeridiem(true)}
            type="button"
          >
            PM
          </button>
        </div>
      </div>
      <div className="restore-schedule-dialog__time-row">
        <input
          aria-invalid={invalid || undefined}
          aria-label={ariaLabel}
          autoComplete="off"
          className="restore-schedule-dialog__time-input"
          id={id}
          inputMode="numeric"
          onBlur={() => {
            if (draft !== null) onCommit(draft)
            setDraft(null)
          }}
          onChange={(event) => {
            const text = event.target.value
            setDraft(text.replace(/^(\d{2})(\d{2})$/u, "$1:$2"))
          }}
          onFocus={(event) => {
            event.currentTarget.select()
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
          placeholder="--:--"
          type="text"
          value={draft ?? shown?.text ?? ""}
        />
        <QuestTimePicker
          ariaLabel={`Choose ${ariaLabel.charAt(0).toLowerCase()}${ariaLabel.slice(1)}`}
          compact
          disabled={false}
          id={`${id}-picker`}
          onChange={(time) => {
            const { pm, text } = twelveHour(time)
            onCommit(`${text}${pm ? "pm" : "am"}`)
          }}
          value={value}
        />
        {nextDay ? (
          <span className="restore-schedule-dialog__next-day" title="Next day">
            +1<span className="sr-only"> next day</span>
          </span>
        ) : null}
      </div>
    </div>
  )
}
