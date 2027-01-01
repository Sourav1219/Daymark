import { Timer } from "lucide-react"

import { ChecklistOutline } from "@/components/shell/tab-icons"
import { RollingNumber } from "@/components/system/rolling-number"
import type { TodayCard } from "@/features/today/types"

function formatFocus(milliseconds: number) {
  const minutes = Math.round(Math.max(0, milliseconds) / 60_000)
  const hours = Math.floor(minutes / 60)
  if (hours) return `${hours}h ${minutes % 60}m`
  return `${minutes}m`
}

function ProgressRing({
  done,
  total,
}: Readonly<{ done: number; total: number }>) {
  const radius = 30
  const circumference = 2 * Math.PI * radius
  const share = total ? done / total : 0
  return (
    <span className="today-summary__progress" aria-hidden="true">
      <svg className="today-summary__ring" viewBox="0 0 72 72">
        <circle
          className="today-summary__ring-track"
          cx="36"
          cy="36"
          r={radius}
        />
        <circle
          className="today-summary__ring-arc"
          cx="36"
          cy="36"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - share)}
        />
      </svg>
      <span className="today-summary__ring-label" data-wide={total >= 100}>
        <RollingNumber value={done} />/<RollingNumber value={total} />
      </span>
    </span>
  )
}

/** The bar's checklist icon (Solar), so the empty ring reads as an empty day,
 * not as something still loading. */
const EmptyDayIcon = ChecklistOutline

/**
 * The day at a glance, above the week strip: how much is done, what is
 * next, and focus time once there is some. Streak, done and missed counts
 * live in the header and the tabs, so they are not repeated here. Past
 * days read as a recap. An empty day uses a lightly tinted card.
 * The + in the bottom bar adds tasks, so it adds no buttons.
 */
export function TodaySummary({
  activeCards,
  activeCount = activeCards.length,
  completedCount,
  focusMs,
  historical,
  missedCount,
  upcoming = false,
}: Readonly<{
  activeCards: readonly TodayCard[]
  activeCount?: number
  completedCount: number
  focusMs: number
  historical: boolean
  missedCount: number
  /** A day still ahead: what is planned, nothing to tick off yet. */
  upcoming?: boolean
}>) {
  const total = activeCount + missedCount + completedCount
  const next = activeCards[0]

  if (total === 0 && !historical) {
    return (
      <section
        aria-label={upcoming ? "This day at a glance" : "Today at a glance"}
        className="today-summary"
        data-variant="start"
      >
        <div className="today-summary__main">
          <span aria-hidden="true" className="today-summary__empty-ring">
            <svg className="today-summary__ring" viewBox="0 0 72 72">
              <circle
                className="today-summary__ring-track"
                cx="36"
                cy="36"
                r="30"
              />
            </svg>
            <EmptyDayIcon />
          </span>
          <div className="today-summary__copy">
            <p className="today-summary__label">
              {upcoming ? "Coming up" : "Fresh start"}
            </p>
            <p className="today-summary__title">Nothing planned yet</p>
            <p className="today-summary__next">
              {upcoming ? "Tap + to plan this day." : "Tap + to plan your day."}
            </p>
          </div>
        </div>
      </section>
    )
  }

  const title = historical
    ? total
      ? `${completedCount} of ${total} done`
      : "A quiet day"
    : upcoming
      ? `${activeCount} ${activeCount === 1 ? "task" : "tasks"} planned`
      : activeCount
        ? `${activeCount} ${activeCount === 1 ? "task" : "tasks"} to go`
        : missedCount
          ? "No upcoming tasks"
          : "Done for now"

  return (
    <section
      aria-label={upcoming ? "This day at a glance" : "Today at a glance"}
      className="today-summary"
    >
      <div className="today-summary__main">
        <ProgressRing done={completedCount} total={total} />
        <div className="today-summary__copy">
          <p className="today-summary__label">
            {historical
              ? "Day recap"
              : upcoming
                ? "Coming up"
                : "Today's progress"}
            {focusMs >= 60_000 ? (
              <span className="today-summary__focus">
                <Timer aria-hidden="true" />
                <span className="sr-only">Focused </span>
                <span>{formatFocus(focusMs)}</span>
              </span>
            ) : null}
          </p>
          <p className="today-summary__title">{title}</p>
          {!historical && next ? (
            <p className="today-summary__next">
              {upcoming ? "First up" : "Up next"}: <strong>{next.title}</strong>
              {next.timeLabel && next.timeLabel !== "Anytime" ? (
                <>
                  {" at\u00a0"}
                  <span className="today-summary__time">
                    {next.timeLabel.replace(/\s*–.*$/u, "")}
                  </span>
                </>
              ) : null}
            </p>
          ) : missedCount && !historical ? (
            <p className="today-summary__next">
              {missedCount} missed · reschedule them below.
            </p>
          ) : null}
        </div>
      </div>
    </section>
  )
}
