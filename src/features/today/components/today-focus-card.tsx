import Link from "next/link"
import { ArrowUp, ChevronRight } from "lucide-react"

import type { DailyStudySummaryView } from "@/features/timer/domain/types"

const dayLetters = ["S", "M", "T", "W", "T", "F", "S"] as const
const dayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const

function utcDate(value: string) {
  return new Date(`${value}T12:00:00Z`)
}

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10)
}

function shiftDays(value: string, days: number) {
  const date = utcDate(value)
  date.setUTCDate(date.getUTCDate() + days)
  return isoDay(date)
}

/** Whole minutes: "35m", "2h", "2h 15m". */
export function formatFocusMinutes(minutes: number) {
  const whole = Math.max(0, Math.round(minutes))
  const hours = Math.floor(whole / 60)
  const rest = whole % 60
  if (!hours) return `${rest}m`
  return rest ? `${hours}h ${rest}m` : `${hours}h`
}

function spokenMinutes(minutes: number) {
  const whole = Math.max(0, Math.round(minutes))
  const hours = Math.floor(whole / 60)
  const rest = whole % 60
  const parts = [
    hours ? `${hours} hour${hours === 1 ? "" : "s"}` : "",
    rest || !hours ? `${rest} minute${rest === 1 ? "" : "s"}` : "",
  ]
  return parts.filter(Boolean).join(" ")
}

type FocusDay = Readonly<{
  date: string
  /** Null for days that have not happened yet. */
  minutes: number | null
  selected: boolean
}>

/**
 * Focus for the week of the selected date (Sunday to Saturday) in one
 * compact row: the total, how it compares with last week, and a bar per
 * day. The whole card opens the timer; with nothing logged it invites a
 * first focus. Today's own focus shows on the summary card, so the bars
 * carry the days and no single day is repeated as a number.
 */
export function TodayFocusCard({
  history,
  selectedDate,
  todayDate,
}: Readonly<{
  history: readonly DailyStudySummaryView[]
  selectedDate: string
  /** The real current day: later days of the week show as still to come. */
  todayDate: string
}>) {
  const minutesOn = new Map(
    history.map((day) => [day.localDate, day.totalMs / 60_000] as const),
  )
  const weekStart = shiftDays(selectedDate, -utcDate(selectedDate).getUTCDay())
  const days: FocusDay[] = dayLetters.map((_, index) => {
    const date = shiftDays(weekStart, index)
    return {
      date,
      minutes: date > todayDate ? null : (minutesOn.get(date) ?? 0),
      selected: date === selectedDate,
    }
  })
  const total = days.reduce((sum, day) => sum + (day.minutes ?? 0), 0)
  let lastWeek = 0
  for (let offset = 1; offset <= 7; offset += 1) {
    lastWeek += minutesOn.get(shiftDays(weekStart, -offset)) ?? 0
  }
  const shownTotal = Math.round(total)
  const shownLast = Math.round(lastWeek)
  const gain = shownLast > 0 ? shownTotal - shownLast : 0
  const empty = shownTotal === 0
  const tallest = Math.max(1, ...days.map((day) => day.minutes ?? 0))

  const lastWeekLine =
    shownLast > 0 ? `Last week ${formatFocusMinutes(shownLast)}` : null
  const label = empty
    ? `No focus yet this week.${
        shownLast > 0 ? ` Last week ${spokenMinutes(shownLast)}.` : ""
      } Start a focus in the timer.`
    : `${spokenMinutes(shownTotal)} of focus this week${
        gain > 0
          ? `, ${spokenMinutes(gain)} more than last week`
          : shownLast > 0
            ? `. Last week ${spokenMinutes(shownLast)}`
            : ""
      }. Open the timer.`

  return (
    <Link
      aria-label={label}
      className="today-focus"
      data-empty={empty || undefined}
      href="/timer"
    >
      <span className="today-focus__summary">
        {empty ? (
          <span className="today-focus__total today-focus__total--empty">
            No focus yet
          </span>
        ) : (
          <span className="today-focus__total">
            {formatFocusMinutes(shownTotal)}
          </span>
        )}
        {gain > 0 && !empty ? (
          <span className="today-focus__note today-focus__note--up">
            <ArrowUp aria-hidden="true" />
            {formatFocusMinutes(gain)} vs last week
          </span>
        ) : (
          <span className="today-focus__note">
            {lastWeekLine ?? "this week"}
          </span>
        )}
      </span>

      <span aria-hidden="true" className="today-focus__week">
        {days.map((day) => (
          <span
            className="today-focus__day"
            data-selected={day.selected || undefined}
            data-state={
              day.minutes === null
                ? "ahead"
                : day.minutes >= 0.5
                  ? "focused"
                  : "none"
            }
            key={day.date}
            title={
              day.minutes === null
                ? undefined
                : `${dayNames[utcDate(day.date).getUTCDay()]}: ${formatFocusMinutes(day.minutes)}`
            }
          >
            <span
              className="today-focus__bar"
              style={
                day.minutes !== null && day.minutes >= 0.5
                  ? {
                      height: `${Math.max(18, Math.round((day.minutes / tallest) * 100))}%`,
                    }
                  : undefined
              }
            />
          </span>
        ))}
        {days.map((day, index) => (
          <span
            className="today-focus__letter"
            data-ahead={day.minutes === null || undefined}
            data-selected={day.selected || undefined}
            key={`${day.date}-letter`}
          >
            {dayLetters[index]}
          </span>
        ))}
      </span>

      {empty ? (
        <>
          <span className="today-focus__start">Start</span>
          {/* Small phones: the pill gives way to the chevron. */}
          <ChevronRight
            aria-hidden="true"
            className="today-focus__chevron today-focus__chevron--narrow"
          />
        </>
      ) : (
        <ChevronRight aria-hidden="true" className="today-focus__chevron" />
      )}
    </Link>
  )
}
