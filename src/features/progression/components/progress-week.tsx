"use client"

import { useState } from "react"

const weekdayNames = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
] as const

function points(value: number) {
  return `${value} ${value === 1 ? "point" : "points"}`
}

/**
 * This week as seven bars. Each active day carries its points. Tap a day
 * to see its full name and points in the heading. Tap it
 * again (or today) to go back to the week's total.
 */
export function ProgressWeek({
  days,
  goal,
  today,
  total,
}: Readonly<{
  days: readonly Readonly<{ date: string; xp: number }>[]
  goal: number
  today: string
  total: number
}>) {
  const [picked, setPicked] = useState<number | null>(null)
  const busiest = Math.max(1, ...days.map((day) => day.xp))
  const pickedDay = picked === null ? null : days[picked]

  return (
    <section aria-labelledby="pg-week-heading" className="pg-card pg-week">
      <div className="pg-card__head">
        <h2 id="pg-week-heading">This week</h2>
        <span aria-live="polite">
          {pickedDay ? (
            <>
              {weekdayNames[picked!]} · <strong>{pickedDay.xp}</strong>{" "}
              {pickedDay.xp === 1 ? "point" : "points"}
            </>
          ) : (
            <>
              <strong>{total}</strong>
              {goal > 0
                ? ` / ${goal} points`
                : total === 1
                  ? " point"
                  : " points"}
            </>
          )}
        </span>
      </div>
      <ol className="pg-week__bars">
        {days.map((day, index) => {
          const future = Boolean(today) && day.date > today
          const isToday = day.date === today
          const shown = day.xp > 0 || picked === index
          return (
            <li
              data-future={future}
              data-picked={picked === index}
              data-today={isToday}
              key={day.date}
            >
              <button
                aria-label={`${weekdayNames[index]}: ${future ? "still to come" : points(day.xp)}`}
                aria-pressed={picked === index}
                disabled={future}
                onClick={() =>
                  setPicked((current) =>
                    current === index || isToday ? null : index,
                  )
                }
                type="button"
              >
                <span className="pg-week__track">
                  <span
                    className="pg-week__bar"
                    data-empty={day.xp === 0}
                    style={{
                      height: `${Math.max(8, Math.round((day.xp / busiest) * 100))}%`,
                    }}
                  >
                    {shown && !future ? (
                      <span aria-hidden="true" className="pg-week__value">
                        {day.xp}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span aria-hidden="true" className="pg-week__day">
                  {weekdayNames[index]!.slice(0, 3)}
                </span>
              </button>
            </li>
          )
        })}
      </ol>
    </section>
  )
}
