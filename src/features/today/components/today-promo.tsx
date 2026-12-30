"use client"

import { useEffect, useRef, useState, useTransition } from "react"
import Link from "next/link"
import { Check, ChevronRight, X } from "lucide-react"

import { FlameIcon } from "@/components/system/flame-icon"
import { claimTodayPromoAction } from "@/features/today/application/today-promo-actions"

const dayNames = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const

/** The last seven days, today last, with each day's weekday. A streak that
 * is still running at the first visit of the day ended yesterday, so its
 * days are the ones just before today. */
function lastSevenDays(todayDate: string, streak: number) {
  const today = new Date(`${todayDate}T00:00:00Z`)
  return Array.from({ length: 7 }, (_, index) => {
    const ago = 6 - index
    const day = new Date(today)
    day.setUTCDate(day.getUTCDate() - ago)
    const isToday = ago === 0
    return {
      name: dayNames[day.getUTCDay()]!,
      state: isToday ? "today" : ago <= streak ? "kept" : "empty",
    } as const
  })
}

/**
 * The daily streak card: your real streak, what finishing one task does to
 * it, and your last seven days. Its once-daily display is atomically claimed
 * from the server after mount; local state only handles the current view.
 */
export function TodayPromo({
  streak = 0,
  todayDate,
}: Readonly<{
  /** The current completion streak, in days. */
  streak?: number
  /** Today in the user's time zone, "YYYY-MM-DD". */
  todayDate: string
}>) {
  const [shown, setShown] = useState(false)
  const [, startTransition] = useTransition()
  const claimRef = useRef<Promise<boolean> | null>(null)

  useEffect(() => {
    let active = true
    const claim = claimRef.current ?? claimTodayPromoAction()
    claimRef.current = claim
    startTransition(async () => {
      try {
        const claimed = await claim
        if (active) setShown(claimed)
      } catch {
        // A failed claim stays hidden and can safely retry on the next visit.
      }
    })

    return () => {
      active = false
    }
  }, [])

  if (!shown) {
    return null
  }

  const title =
    streak > 0 ? `Keep your ${streak}-day streak` : "Start your streak"
  const text =
    streak > 0
      ? `Finish one task today to make it ${streak + 1}.`
      : "Finish one task today to begin it."
  const days = lastSevenDays(todayDate, streak)

  return (
    <section aria-labelledby="daily-streak-title" className="daily-streak">
      <div className="daily-streak__main">
        <span aria-hidden="true" className="daily-streak__flame">
          <FlameIcon />
        </span>
        <div className="daily-streak__copy">
          <p className="daily-streak__title" id="daily-streak-title">
            {title}
          </p>
          <p className="daily-streak__text">{text}</p>
        </div>
      </div>
      <div className="daily-streak__foot">
        <ol aria-label="Your last seven days" className="daily-streak__days">
          {days.map((day, index) => (
            <li
              aria-label={`${day.name}: ${
                day.state === "kept"
                  ? "finished something"
                  : day.state === "today"
                    ? "today, still to do"
                    : "nothing finished"
              }`}
              data-state={day.state}
              key={index}
            >
              <span aria-hidden="true" className="daily-streak__dot">
                {day.state === "kept" ? <Check /> : null}
              </span>
              <span aria-hidden="true">{day.name[0]}</span>
            </li>
          ))}
        </ol>
        <Link className="daily-streak__link" href="/progress">
          <span>
            <span className="daily-streak__link-lead">View</span>{" "}
            <span className="daily-streak__link-word">progress</span>
          </span>
          <ChevronRight aria-hidden="true" />
        </Link>
      </div>
      <button
        aria-label="Dismiss"
        className="daily-streak__close"
        onClick={() => setShown(false)}
        type="button"
      >
        <X aria-hidden="true" />
      </button>
    </section>
  )
}
