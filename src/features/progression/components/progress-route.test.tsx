import { fireEvent, render, screen, within } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const { getProgressionDashboard } = vi.hoisted(() => ({
  getProgressionDashboard: vi.fn(),
}))

vi.mock("@/features/progression/queries/progression-query-service", () => ({
  getProgressionDashboard,
}))

import { ProgressRoute } from "./progress-route"

const access = {
  role: "owner" as const,
  userId: "11111111-1111-4111-8111-111111111111",
  workspaceId: "22222222-2222-4222-8222-222222222222",
}

describe("ProgressRoute", () => {
  beforeEach(() => {
    getProgressionDashboard.mockResolvedValue({
      bestStreak: 4,
      currentStreak: 3,
      daily: { goal: 50, percent: 70, xp: 35 },
      history: [
        {
          earnedForLocalDate: "2026-08-08",
          eventType: "quest_completion",
          occurredAt: "2026-08-08T12:00:00.000Z",
          questId: "33333333-3333-4333-8333-333333333333",
          questTitle: "Accessible task",
          reason: "quest_completion",
          xpDelta: 35,
        },
        {
          earnedForLocalDate: "2026-08-08",
          eventType: "quest_reopened",
          occurredAt: "2026-08-08T13:00:00.000Z",
          questId: "44444444-4444-4444-8444-444444444444",
          questTitle: "Corrected task",
          reason: "quest_reopen_reversal",
          xpDelta: -20,
        },
      ],
      level: {
        currentThreshold: 250,
        level: 3,
        nextThreshold: 450,
        percent: 67,
        pointsForLevel: 200,
        pointsInLevel: 135,
        pointsToNextLevel: 65,
      },
      timezone: "UTC",
      today: "2026-08-08",
      totalXp: 385,
      weekDays: [
        ["2026-08-03", 0],
        ["2026-08-04", 20],
        ["2026-08-05", 0],
        ["2026-08-06", 35],
        ["2026-08-07", 0],
        ["2026-08-08", 35],
        ["2026-08-09", 0],
      ].map(([date, xp]) => ({ date, keptStreak: Number(xp) > 0, xp })),
      weekly: { goal: 250, percent: 36, xp: 90 },
    })
  })

  it("shows the level, this week, today, the streak and recent wins", async () => {
    render(await ProgressRoute({ access }))

    expect(
      screen.getByRole("heading", { level: 1, name: "Progress" }),
    ).toBeInTheDocument()
    expect(screen.getByText("385 total points")).toBeInTheDocument()
    expect(screen.queryByText(/rank|hunter/iu)).not.toBeInTheDocument()

    // Level: the number in the ring, points in it, and what is left.
    const level = screen.getByRole("region", { name: "Level" })
    expect(
      within(level).getByText("135 of 200 points earned"),
    ).toBeInTheDocument()
    expect(within(level).getByText("65 points to Level 4")).toBeInTheDocument()

    const progressbars = screen.getAllByRole("progressbar")
    expect(progressbars).toHaveLength(2)
    expect(progressbars[0]).toHaveAccessibleName(
      "Level 3 progress: 135 of 200 points",
    )
    expect(progressbars[1]).toHaveAccessibleName("Today: 35 of 50 points")

    // This week: one bar a day, Monday first; Sunday is still to come.
    const week = screen.getByRole("region", { name: "This week" })
    expect(within(week).getByText("90")).toBeInTheDocument()
    const days = within(week).getAllByRole("button")
    expect(days).toHaveLength(7)
    expect(within(days[1]!).getByText("20")).toBeVisible()
    expect(within(days[1]!).getByText("Tue")).toBeVisible()
    expect(screen.getByText("15 points to go")).toBeVisible()
    expect(days[5]).toHaveAccessibleName("Saturday: 35 points")
    expect(days[6]).toHaveAccessibleName("Sunday: still to come")
    expect(days[6]).toBeDisabled()

    // Tapping a day says its points in the heading; again, the total.
    fireEvent.click(days[3]!)
    expect(within(week).getByText(/Thursday ·/u)).toHaveTextContent(
      "Thursday · 35 points",
    )
    fireEvent.click(days[3]!)
    expect(within(week).getByText("90")).toBeInTheDocument()

    const streak = screen.getByRole("region", { name: "Streak" })
    expect(within(streak).getByText(/3 days/u)).toBeInTheDocument()
    expect(within(streak).getByText("Best 4")).toBeInTheDocument()
    // This week's days: kept where points were earned, then days ahead.
    const kept = within(streak)
      .getAllByRole("listitem")
      .map((day) => day.getAttribute("data-state"))
    expect(kept).toEqual([
      "missed",
      "done",
      "missed",
      "done",
      "missed",
      "done",
      "ahead",
    ])

    // Recent wins: today's tasks, each linking home, with its points.
    const wins = screen.getByRole("region", { name: "Recent wins" })
    const todayWins = within(wins).getByRole("region", {
      name: "Today, +15 points",
    })
    expect(
      within(todayWins).getByRole("link", { name: "Accessible task" }),
    ).toHaveAttribute(
      "href",
      "/today?date=2026-08-08&task=33333333-3333-4333-8333-333333333333",
    )
    expect(within(todayWins).getByText("+35")).toBeInTheDocument()
    expect(within(todayWins).getByText("−20")).toBeInTheDocument()
    expect(
      within(todayWins).getByText(/Reopened task correction/u),
    ).toBeInTheDocument()
  })

  it("counts a zero-point completion and keeps its Home link visible", async () => {
    const base = await getProgressionDashboard()
    getProgressionDashboard.mockResolvedValue({
      ...base,
      completedToday: 1,
      history: [{ ...base.history[0], xpDelta: 0, priority: "medium" }],
    })
    render(await ProgressRoute({ access }))
    expect(screen.getByText(/1 done today/)).toBeVisible()
    expect(screen.getByText(/Completed · No points/)).toBeVisible()
    expect(screen.getByRole("link", { name: "Accessible task" })).toBeVisible()
    expect(screen.queryByText("How points work")).not.toBeInTheDocument()
  })

  it("shows the exact remaining points near a level and a met daily goal", async () => {
    const base = await getProgressionDashboard()
    getProgressionDashboard.mockResolvedValue({
      ...base,
      daily: { goal: 50, percent: 100, xp: 55 },
      level: { ...base.level, pointsInLevel: 185, pointsToNextLevel: 15 },
    })
    render(await ProgressRoute({ access }))

    const today = screen.getByRole("region", { name: "Today" })
    expect(today).toHaveAttribute("data-met", "true")
    expect(within(today).getByText("Goal met")).toBeInTheDocument()
    expect(screen.getByText("15 points to Level 4")).toBeInTheDocument()
  })

  it("shows five wins, then the rest behind Show more", async () => {
    const base = await getProgressionDashboard()
    const entry = base.history[0]
    getProgressionDashboard.mockResolvedValue({
      ...base,
      history: Array.from({ length: 8 }, (_, index) => ({
        ...entry,
        occurredAt: `2026-08-08T0${index}:00:00.000Z`,
        questTitle: `Task ${index + 1}`,
      })),
    })
    const { container } = render(await ProgressRoute({ access }))

    expect(container.querySelectorAll("li[data-extra]")).toHaveLength(3)
    fireEvent.click(screen.getByRole("button", { name: "Show 3 more" }))
    expect(
      screen.queryByRole("button", { name: /Show \d+ more/u }),
    ).not.toBeInTheDocument()
    expect(container.querySelector(".pg-wins__days")).toHaveAttribute(
      "data-expanded",
      "true",
    )
  })

  it("says what to do on a first visit instead of empty numbers", async () => {
    const base = await getProgressionDashboard()
    getProgressionDashboard.mockResolvedValue({
      ...base,
      bestStreak: 0,
      currentStreak: 0,
      daily: { goal: 0, percent: 0, xp: 0 },
      history: [],
      level: {
        ...base.level,
        level: 1,
        percent: 0,
        pointsInLevel: 0,
        pointsToNextLevel: 100,
      },
      totalXp: 0,
      weekly: { goal: 0, percent: 0, xp: 0 },
      weekDays: base.weekDays.map(({ date }: { date: string }) => ({
        date,
        keptStreak: false,
        xp: 0,
      })),
    })
    render(await ProgressRoute({ access }))

    expect(screen.getByText("0 total points")).toBeInTheDocument()
    expect(screen.getByText("100 points to Level 2")).toBeInTheDocument()
    expect(
      screen.getByText("Finish your first task to start filling the ring."),
    ).toBeInTheDocument()
    const week = screen.getByRole("region", { name: "This week" })
    expect(within(week).getAllByRole("button")).toHaveLength(7)
    expect(week).toHaveTextContent("0 points")
    expect(week).not.toHaveTextContent("/ 0 points")
    expect(screen.getByText("No tasks planned")).toBeInTheDocument()
    expect(screen.queryByText(/Best/u)).not.toBeInTheDocument()
  })
})
