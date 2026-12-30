import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { TodayPromo } from "@/features/today/components/today-promo"

const { claimTodayPromoAction } = vi.hoisted(() => ({
  claimTodayPromoAction: vi.fn(),
}))

vi.mock("@/features/today/application/today-promo-actions", () => ({
  claimTodayPromoAction,
}))

// Thursday 10 December 2026.
const todayDate = "2026-12-10"

describe("TodayPromo", () => {
  beforeEach(() => {
    claimTodayPromoAction.mockReset()
  })

  it("says your streak and what finishing one task does to it", async () => {
    claimTodayPromoAction.mockResolvedValue(true)
    render(<TodayPromo streak={5} todayDate={todayDate} />)

    expect(screen.queryByText(/streak/iu)).not.toBeInTheDocument()
    expect(await screen.findByText("Keep your 5-day streak")).toBeVisible()
    expect(
      screen.getByText("Finish one task today to make it 6."),
    ).toBeVisible()
    expect(screen.getByRole("link", { name: "View progress" })).toHaveAttribute(
      "href",
      "/progress",
    )
  })

  it("invites a first streak when there is none yet", async () => {
    claimTodayPromoAction.mockResolvedValue(true)
    render(<TodayPromo streak={0} todayDate={todayDate} />)

    expect(await screen.findByText("Start your streak")).toBeVisible()
    expect(screen.getByText("Finish one task today to begin it.")).toBeVisible()
  })

  it("shows the last seven days: finished ones, then today still to do", async () => {
    claimTodayPromoAction.mockResolvedValue(true)
    render(<TodayPromo streak={5} todayDate={todayDate} />)

    const days = within(
      await screen.findByRole("list", { name: "Your last seven days" }),
    ).getAllByRole("listitem")
    expect(days.map((day) => day.getAttribute("aria-label"))).toEqual([
      "Friday: nothing finished",
      "Saturday: finished something",
      "Sunday: finished something",
      "Monday: finished something",
      "Tuesday: finished something",
      "Wednesday: finished something",
      "Thursday: today, still to do",
    ])
    expect(days.map((day) => day.getAttribute("data-state"))).toEqual([
      "empty",
      "kept",
      "kept",
      "kept",
      "kept",
      "kept",
      "today",
    ])
  })

  it("marks no earlier day without a streak, and caps a long one at six", async () => {
    claimTodayPromoAction.mockResolvedValue(true)
    const { unmount } = render(<TodayPromo streak={0} todayDate={todayDate} />)
    let days = within(
      await screen.findByRole("list", { name: "Your last seven days" }),
    ).getAllByRole("listitem")
    expect(days.filter((day) => day.dataset.state === "kept")).toHaveLength(0)
    unmount()

    render(<TodayPromo streak={40} todayDate={todayDate} />)
    expect(await screen.findByText("Keep your 40-day streak")).toBeVisible()
    days = within(screen.getByRole("list")).getAllByRole("listitem")
    expect(days.filter((day) => day.dataset.state === "kept")).toHaveLength(6)
  })

  it("lets the user dismiss it", async () => {
    claimTodayPromoAction.mockResolvedValue(true)
    render(<TodayPromo streak={2} todayDate={todayDate} />)

    expect(await screen.findByText("Keep your 2-day streak")).toBeVisible()
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(screen.queryByText("Keep your 2-day streak")).not.toBeInTheDocument()
  })

  it("stays hidden when today's display was already claimed", async () => {
    claimTodayPromoAction.mockResolvedValue(false)
    render(<TodayPromo streak={5} todayDate={todayDate} />)

    await waitFor(() => expect(claimTodayPromoAction).toHaveBeenCalledOnce())
    expect(screen.queryByText("Keep your 5-day streak")).not.toBeInTheDocument()
  })
})
