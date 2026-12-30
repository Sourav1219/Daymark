import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import type { TodayCard } from "@/features/today/types"

import { TodayCaughtUp } from "./today-caught-up"
import { TodayFocusCard } from "./today-focus-card"
import { TodaySummary } from "./today-summary"
import { timelineTime } from "./today-tasks"

function card(overrides: Partial<TodayCard>): TodayCard {
  return {
    id: "t1",
    priority: "medium",
    status: "open",
    steps: 0,
    timeLabel: "6:30 PM – 8:30 PM",
    title: "Write the report",
    version: 1,
    ...overrides,
  } as TodayCard
}

describe("TodaySummary", () => {
  it("shows progress, the next task and focus time without repeating the streak", () => {
    render(
      <TodaySummary
        activeCards={[card({}), card({ id: "t2", title: "Call Priya" })]}
        completedCount={1}
        focusMs={85 * 60_000}
        historical={false}
        missedCount={0}
      />,
    )

    expect(screen.getByText("2 tasks to go")).toBeInTheDocument()
    expect(screen.getByText("Write the report")).toBeInTheDocument()
    expect(screen.getByText(/6:30 PM/u)).toBeInTheDocument()
    expect(screen.getByText("1h 25m")).toBeInTheDocument()
    expect(screen.queryByText(/Streak/u)).not.toBeInTheDocument()
  })

  it("invites the first task on an empty day", () => {
    render(
      <TodaySummary
        activeCards={[]}
        completedCount={0}
        focusMs={0}
        historical={false}
        missedCount={0}
      />,
    )

    expect(screen.getByText("Nothing planned yet")).toBeInTheDocument()
    expect(screen.getByText("Tap + to plan your day.")).toBeInTheDocument()
    // New task and the focus card sit right below: no second set of buttons.
    expect(screen.queryByRole("button")).toBeNull()
    expect(screen.queryByRole("link")).toBeNull()
  })

  it("reads as a recap on past days", () => {
    render(
      <TodaySummary
        activeCards={[]}
        completedCount={3}
        focusMs={0}
        historical
        missedCount={1}
      />,
    )

    expect(screen.getByText("Day recap")).toBeInTheDocument()
    expect(screen.getByText("3 of 4 done")).toBeInTheDocument()
  })

  it("reads as what is planned on an upcoming day", () => {
    render(
      <TodaySummary
        activeCards={[card({}), card({ id: "t2", title: "Call Priya" })]}
        completedCount={0}
        focusMs={0}
        historical={false}
        missedCount={0}
        upcoming
      />,
    )

    expect(screen.getByText("Coming up")).toBeInTheDocument()
    expect(screen.getByText("2 tasks planned")).toBeInTheDocument()
    expect(screen.getByText(/First up:/u)).toBeInTheDocument()
  })

  it("invites planning, not a focus, on an empty upcoming day", () => {
    render(
      <TodaySummary
        activeCards={[]}
        completedCount={0}
        focusMs={0}
        historical={false}
        missedCount={0}
        upcoming
      />,
    )

    expect(screen.getByText("Tap + to plan this day.")).toBeInTheDocument()
    expect(screen.queryByRole("link")).toBeNull()
  })
})

describe("TodayCaughtUp", () => {
  it("says what is true now: missed first, otherwise all done", () => {
    const { rerender } = render(
      <TodayCaughtUp doneCount={2} historical={false} missedCount={1} />,
    )
    expect(screen.getByText("All caught up")).toBeInTheDocument()
    expect(
      screen.getByText("1 missed task needs a new time."),
    ).toBeInTheDocument()

    rerender(<TodayCaughtUp doneCount={0} historical={false} missedCount={2} />)
    expect(
      screen.getByText("2 missed tasks need a new time."),
    ).toBeInTheDocument()

    rerender(<TodayCaughtUp doneCount={3} historical={false} missedCount={0} />)
    expect(
      screen.getByText("Everything planned for today is done."),
    ).toBeInTheDocument()

    rerender(<TodayCaughtUp doneCount={3} historical missedCount={0} />)
    expect(screen.getByText("Nothing left open")).toBeInTheDocument()
    expect(screen.getByText("Everything planned was done.")).toBeInTheDocument()
  })
})

describe("TodayFocusCard", () => {
  const minutes = (value: number) => value * 60_000

  it("totals the selected week and opens the timer", () => {
    const { container } = render(
      <TodayFocusCard
        history={[
          { localDate: "2026-12-01", sessionCount: 1, totalMs: minutes(30) },
          { localDate: "2026-12-05", sessionCount: 2, totalMs: minutes(60) },
          // Outside the week of 29 Nov – 5 Dec: ignored.
          { localDate: "2026-12-07", sessionCount: 1, totalMs: minutes(99) },
        ]}
        selectedDate="2026-12-05"
        todayDate="2026-12-05"
      />,
    )

    expect(screen.getByText("1h 30m")).toBeInTheDocument()
    expect(screen.getByText("this week")).toBeInTheDocument()
    expect(
      screen.getByRole("link", {
        name: "1 hour 30 minutes of focus this week. Open the timer.",
      }),
    ).toHaveAttribute("href", "/timer")
    const states = [...container.querySelectorAll(".today-focus__day")].map(
      (day) => day.getAttribute("data-state"),
    )
    expect(states).toEqual([
      "none",
      "none",
      "focused",
      "none",
      "none",
      "none",
      "focused",
    ])
  })

  it("says how much more than last week, in green only when it is more", () => {
    render(
      <TodayFocusCard
        history={[
          // Last week (22 – 28 Nov): 1h 40m.
          { localDate: "2026-11-23", sessionCount: 2, totalMs: minutes(100) },
          // This week so far: 2h 15m.
          { localDate: "2026-11-29", sessionCount: 1, totalMs: minutes(25) },
          { localDate: "2026-11-30", sessionCount: 2, totalMs: minutes(50) },
          { localDate: "2026-12-02", sessionCount: 1, totalMs: minutes(35) },
          { localDate: "2026-12-03", sessionCount: 1, totalMs: minutes(25) },
        ]}
        selectedDate="2026-12-03"
        todayDate="2026-12-03"
      />,
    )

    expect(screen.getByText("2h 15m")).toBeInTheDocument()
    expect(screen.getByText("35m vs last week")).toHaveClass(
      "today-focus__note--up",
    )
  })

  it("shows last week in grey when this week is behind so far", () => {
    const { container } = render(
      <TodayFocusCard
        history={[
          { localDate: "2026-11-30", sessionCount: 2, totalMs: minutes(100) },
          { localDate: "2026-12-06", sessionCount: 1, totalMs: minutes(25) },
        ]}
        selectedDate="2026-12-06"
        todayDate="2026-12-06"
      />,
    )

    expect(screen.getByText("25m")).toBeInTheDocument()
    expect(screen.getByText("Last week 1h 40m")).not.toHaveClass(
      "today-focus__note--up",
    )
    // Sunday: the rest of the week is still to come.
    const ahead = container.querySelectorAll(
      ".today-focus__day[data-state='ahead']",
    )
    expect(ahead).toHaveLength(6)
  })

  it("invites a first focus when the week is empty", () => {
    render(
      <TodayFocusCard
        history={[
          { localDate: "2026-11-30", sessionCount: 2, totalMs: minutes(100) },
        ]}
        selectedDate="2026-12-08"
        todayDate="2026-12-08"
      />,
    )

    expect(screen.getByText("No focus yet")).toBeInTheDocument()
    expect(screen.getByText("Last week 1h 40m")).toBeInTheDocument()
    expect(screen.getByText("Start")).toBeInTheDocument()
    expect(
      screen.getByRole("link", {
        name: "No focus yet this week. Last week 1 hour 40 minutes. Start a focus in the timer.",
      }),
    ).toHaveAttribute("href", "/timer")
  })
})

describe("timelineTime", () => {
  it("splits a time range for the narrow timeline column", () => {
    expect(timelineTime("6:30 PM – 8:30 PM")).toEqual({
      end: "8:30",
      main: "6:30",
      sub: "PM",
    })
    expect(timelineTime("Due 9:00 AM")).toEqual({ main: "9:00", sub: "AM" })
    expect(timelineTime("Anytime")).toEqual({ main: "Any", sub: "time" })
  })
})
