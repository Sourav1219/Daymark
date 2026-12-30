"use client"

import type { StreakDetails } from "@/features/progression/queries/progression-query-service"
import Link from "next/link"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from "react"
import { ChevronLeft, ChevronRight } from "lucide-react"

import { greetingFor } from "@/lib/formatting/greeting"
import { StreakButton } from "@/features/progression/components/streak-button"
import { NotificationMenu } from "@/features/reminders/components/notification-menu"
import type { ReminderInboxData } from "@/features/reminders/domain/types"
import { latestTodayDate } from "@/features/quests/domain/today-window"

const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const

type TodayHeaderProps = Readonly<{
  activeLabelId?: string
  inbox: ReminderInboxData
  referenceNow: string
  /**
   * Called when a day is picked. Return true when the page shows that day
   * itself (no page load); otherwise the link navigates as usual.
   */
  onDateNavigate?: ((date: string) => boolean | void) | undefined
  selectedDate: string
  streak: number
  streakDetails?: StreakDetails | undefined
  /** Shown under the week strip: the chosen day's summary. */
  summary?: ReactNode
  todayDate: string
  timezone: string
  userName?: string
  /** A quiet dot under days with tasks; orange where one was missed. */
  weekMarks?: Readonly<Record<string, "missed" | "tasks">> | undefined
}>

// Keep the server time for hydration. While Today is open, check at the
// next local hour and when the user returns from a background tab.
function useGreeting(referenceNow: string, timezone: string) {
  const [tick, setTick] = useState<{ reference: string; now: string } | null>(
    null,
  )
  useEffect(() => {
    const clock = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      minute: "numeric",
    })
    let timer: number
    function schedule() {
      const now = new Date()
      const remaining =
        (60 - Number(clock.format(now))) * 60000 -
        now.getSeconds() * 1000 -
        now.getMilliseconds()
      timer = window.setTimeout(update, remaining)
    }
    function update() {
      window.clearTimeout(timer)
      if (document.hidden) return
      setTick({ reference: referenceNow, now: new Date().toISOString() })
      schedule()
    }
    schedule()
    document.addEventListener("visibilitychange", update)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", update)
    }
  }, [referenceNow, timezone])
  return greetingFor(
    tick?.reference === referenceNow ? tick.now : referenceNow,
    timezone,
  )
}

type GreetingFit = "full" | "small" | "hi"

/** The "small" step, as in today-redesign.css. */
const smallScale = 0.86

/**
 * A first guess, from the length alone, at how the greeting fits on one
 * line: it is what the server renders, so a long name rarely shows cut off
 * before the browser measures the real width.
 */
function guessGreetingFit(greeting: string, firstName: string): GreetingFit {
  if (!firstName) return "full"
  const length = greeting.length + 2 + firstName.length
  if (length <= 24) return "full"
  if (length <= 27) return "small"
  return "hi"
}

/**
 * Keeps the greeting on one line without cutting the name: at full size if
 * it fits, else a little smaller, else "Hi, Name" at full size. Only a name
 * too long even for that is cut with an ellipsis. An invisible copy of the
 * full greeting is measured against the heading's width, again whenever the
 * width changes and once the web font has loaded.
 */
function useGreetingFit(
  title: RefObject<HTMLHeadingElement | null>,
  measure: RefObject<HTMLSpanElement | null>,
  guess: GreetingFit,
  key: string,
) {
  const [fit, setFit] = useState<GreetingFit>(guess)
  const [lastKey, setLastKey] = useState(key)
  if (lastKey !== key) {
    setLastKey(key)
    setFit(guess)
  }

  useLayoutEffect(() => {
    const heading = title.current
    const copy = measure.current
    if (!heading || !copy) return
    const refit = () => {
      const room = heading.clientWidth
      if (!room) return
      // Text width scales with the font size, so one measurement at full
      // size also answers for the smaller step.
      const width = copy.scrollWidth
      setFit(
        width <= room + 1
          ? "full"
          : width * smallScale <= room + 1
            ? "small"
            : "hi",
      )
    }
    refit()
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(refit)
    observer?.observe(heading)
    let active = true
    void document.fonts?.ready.then(() => {
      if (active) refit()
    })
    return () => {
      active = false
      observer?.disconnect()
    }
  }, [title, measure, key])

  return fit
}

function utcDate(value: string): Date {
  return new Date(`${value}T12:00:00Z`)
}

function dateValue(date: Date): string {
  return date.toISOString().slice(0, 10)
}

function addDays(value: string, amount: number): string {
  const date = utcDate(value)
  date.setUTCDate(date.getUTCDate() + amount)
  return dateValue(date)
}

export function TodayHeader({
  activeLabelId,
  inbox,
  referenceNow,
  onDateNavigate,
  selectedDate,
  streak,
  streakDetails,
  summary,
  todayDate,
  timezone,
  userName = "",
  weekMarks = {},
}: TodayHeaderProps) {
  const firstName = userName.trim().split(/\s+/u)[0]
  const greeting = useGreeting(referenceNow, timezone)
  const ask = greeting.ask ? "?" : ""
  const titleRef = useRef<HTMLHeadingElement>(null)
  const measureRef = useRef<HTMLSpanElement>(null)
  const fit = useGreetingFit(
    titleRef,
    measureRef,
    guessGreetingFit(`${greeting.text}${ask}`, firstName ?? ""),
    `${greeting.text}|${firstName ?? ""}`,
  )
  const dateHref = (date: string) => ({
    pathname: "/today",
    query: {
      date,
      ...(activeLabelId && activeLabelId !== "any"
        ? { labelId: activeLabelId }
        : {}),
    },
  })
  const latestDate = latestTodayDate(todayDate)
  const anchor = utcDate(selectedDate)
  const weekday = anchor.getUTCDay()
  const days = dayNames.map((name, offset) => {
    const day = new Date(anchor)
    day.setUTCDate(anchor.getUTCDate() - weekday + offset)
    const value = dateValue(day)

    return {
      disabled: value > latestDate,
      isSelected: value === selectedDate,
      isToday: value === todayDate,
      name,
      num: day.getUTCDate(),
      value,
    }
  })
  const dateLabel = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "long",
    timeZone: "UTC",
    weekday: "long",
  })
    .format(anchor)
    .replace(/^(\w+) /u, "$1, ")
  const shortDate = new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    weekday: "short",
  })
    .format(anchor)
    .replace(/^(\w+) /u, "$1, ")
  // The line above the greeting names the day you're looking at; away from
  // today it also offers the way back, in the same line, so nothing moves.
  const viewingToday = selectedDate === todayDate
  const relativeDay =
    selectedDate === addDays(todayDate, 1)
      ? "Tomorrow"
      : selectedDate === addDays(todayDate, -1)
        ? "Yesterday"
        : null
  // Home shows a picked day in place: the link's page load is cancelled,
  // and the days aren't pre-loaded (each would cost a full Home render).
  function pickDay(event: { preventDefault: () => void }, date: string) {
    if (onDateNavigate?.(date) === true) event.preventDefault()
  }
  const previousDate = addDays(selectedDate, -1)
  const nextDate = addDays(selectedDate, 1)

  return (
    <header className="today-topbar" data-daypart={greeting.part}>
      <span aria-hidden="true" className="today-topbar__wash" />
      <div className="today-topbar__intro">
        <div className="today-topbar__row">
          <div className="today-topbar__when">
            {viewingToday ? null : (
              <Link
                className="today-topbar__back"
                href={dateHref(todayDate)}
                onNavigate={(event) => pickDay(event, todayDate)}
                prefetch={!onDateNavigate}
              >
                <ChevronLeft aria-hidden="true" />
                Today
              </Link>
            )}
            <time className="today-topbar__date" dateTime={selectedDate}>
              {viewingToday ? (
                <>
                  <span className="today-topbar__day">Today</span> · {shortDate}
                </>
              ) : (
                (relativeDay ?? shortDate)
              )}
              <span className="sr-only">
                {viewingToday || relativeDay ? `, ${dateLabel}` : ""}
              </span>
            </time>
          </div>
          <div className="today-topbar__actions">
            <NotificationMenu
              inbox={inbox}
              referenceNow={referenceNow}
              timezone={timezone}
            />
            <StreakButton streak={streak} streakDetails={streakDetails} />
          </div>
        </div>
        <h1 className="today-topbar__title" data-fit={fit} ref={titleRef}>
          {firstName ? (
            <>
              {fit === "hi" ? "Hi" : greeting.text},{" "}
              <span className="today-topbar__name">{firstName}</span>
              {fit === "hi" ? "" : ask}
            </>
          ) : (
            `${greeting.text}${ask}`
          )}
        </h1>
        {firstName ? (
          <span
            aria-hidden="true"
            className="today-topbar__title today-topbar__title-measure"
            ref={measureRef}
          >
            {greeting.text}, {firstName}
            {ask}
          </span>
        ) : null}
      </div>

      <nav aria-label="Choose activity date" className="today-date-nav">
        <Link
          aria-label="Previous day"
          className="today-date-nav__arrow"
          href={dateHref(previousDate)}
          onNavigate={(event) => pickDay(event, previousDate)}
          prefetch={!onDateNavigate}
        >
          <ChevronLeft aria-hidden="true" />
          <span className="sr-only">Previous day</span>
        </Link>
        <div
          className="today-week"
          style={{ "--weekday": weekday } as CSSProperties}
        >
          {days.map((day) =>
            day.disabled ? (
              <span
                aria-disabled="true"
                className="today-day"
                data-selected={false}
                key={day.value}
              >
                <span className="today-day__name">{day.name}</span>
                <span className="today-day__num">{day.num}</span>
              </span>
            ) : (
              <Link
                aria-current={day.isSelected ? "date" : undefined}
                className="today-day"
                data-mark={weekMarks[day.value]}
                data-selected={day.isSelected}
                data-today={day.isToday || undefined}
                href={dateHref(day.value)}
                key={day.value}
                onNavigate={(event) => pickDay(event, day.value)}
                prefetch={!onDateNavigate}
              >
                <span className="today-day__name">{day.name}</span>
                <span className="today-day__num">{day.num}</span>
                {weekMarks[day.value] ? (
                  <span className="sr-only">
                    {weekMarks[day.value] === "missed"
                      ? ", missed tasks"
                      : ", has tasks"}
                  </span>
                ) : null}
              </Link>
            ),
          )}
        </div>
        {nextDate <= latestDate ? (
          <Link
            aria-label="Next day"
            className="today-date-nav__arrow"
            href={dateHref(nextDate)}
            onNavigate={(event) => pickDay(event, nextDate)}
            prefetch={!onDateNavigate}
          >
            <ChevronRight aria-hidden="true" />
            <span className="sr-only">Next day</span>
          </Link>
        ) : (
          <span
            aria-disabled="true"
            className="today-date-nav__arrow today-date-nav__arrow--disabled"
          >
            <ChevronRight aria-hidden="true" />
          </span>
        )}
      </nav>

      {summary}
    </header>
  )
}
