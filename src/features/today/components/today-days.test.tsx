import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import type { HomePage } from "@/features/today/types"

const loadHomeDay = vi.hoisted(() => vi.fn())

vi.mock("@/features/today/application/home-actions", () => ({
  loadHomeDay,
}))

// Home itself is covered elsewhere; here it only shows what it is given.
vi.mock("@/features/today/components/home-experience", () => ({
  HomeExperience: (props: {
    initialPages: readonly HomePage[]
    loadingDay?: boolean
    onDateNavigate: (date: string) => boolean
    selectedDate: string
  }) => (
    <div>
      <p data-testid="day">{props.selectedDate}</p>
      <p data-testid="state">
        {props.loadingDay
          ? "loading"
          : (props.initialPages[0]?.cards[0]?.title ?? "empty")}
      </p>
      <button onClick={() => props.onDateNavigate("2026-09-02")} type="button">
        Wed
      </button>
      <button onClick={() => props.onDateNavigate("2026-09-01")} type="button">
        Tue
      </button>
    </div>
  ),
}))

import { TodayDays } from "./today-days"

function pages(title: string): HomePage[] {
  return [
    {
      bucket: "active",
      cards: [
        {
          id: title,
          priority: "medium",
          status: "open",
          steps: 0,
          timeLabel: "Anytime",
          title,
          version: 1,
        },
      ],
      hasMore: false,
      offset: 0,
    },
  ]
}

const base = {
  activeLabelId: "any",
  facets: { priorities: [], types: [] },
  history: [],
  inbox: { dueSoonQuests: [] },
  labels: [],
  referenceNow: "2026-09-01T09:00:00.000Z",
  streak: 0,
  timezone: "UTC",
  todayDate: "2026-09-01",
}

describe("TodayDays", () => {
  beforeEach(() => {
    loadHomeDay.mockReset()
    window.history.replaceState(null, "", "/today")
  })

  it("moves to a picked day in place, loading it once and remembering it", async () => {
    let finish: (() => void) | undefined
    loadHomeDay.mockImplementation(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              history: base.history,
              facets: base.facets,
              pages: pages("Wednesday task"),
              weekMarks: { "2026-09-02": "tasks" },
            })
        }),
    )
    render(
      <TodayDays
        {...base}
        initialPages={pages("Tuesday task")}
        selectedDate="2026-09-01"
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Wed" }))
    // The header moves at once; the day shows as loading, the address follows.
    expect(screen.getByTestId("day")).toHaveTextContent("2026-09-02")
    expect(screen.getByTestId("state")).toHaveTextContent("loading")
    expect(window.location.search).toBe("?date=2026-09-02")

    await act(async () => finish?.())
    expect(screen.getByTestId("state")).toHaveTextContent("Wednesday task")

    // Back to a day already seen: instant, no second request.
    fireEvent.click(screen.getByRole("button", { name: "Tue" }))
    expect(screen.getByTestId("state")).toHaveTextContent("Tuesday task")
    fireEvent.click(screen.getByRole("button", { name: "Wed" }))
    expect(screen.getByTestId("state")).toHaveTextContent("Wednesday task")
    expect(loadHomeDay).toHaveBeenCalledTimes(1)
  })

  it("lets fresh server data win over a remembered day", () => {
    const view = render(
      <TodayDays
        {...base}
        initialPages={pages("Before")}
        selectedDate="2026-09-01"
      />,
    )
    view.rerender(
      <TodayDays
        {...base}
        initialPages={pages("After a change")}
        selectedDate="2026-09-01"
      />,
    )
    expect(screen.getByTestId("state")).toHaveTextContent("After a change")
  })

  it("ignores an older day response that finishes after a server refresh", async () => {
    let finish: (() => void) | undefined
    loadHomeDay.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = () =>
            resolve({
              history: base.history,
              facets: base.facets,
              pages: pages("Old Wednesday data"),
              weekMarks: {},
            })
        }),
    )
    const view = render(
      <TodayDays
        {...base}
        initialPages={pages("Tuesday")}
        selectedDate="2026-09-01"
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Wed" }))

    view.rerender(
      <TodayDays
        {...base}
        initialPages={pages("Fresh Wednesday data")}
        selectedDate="2026-09-02"
      />,
    )
    await act(async () => finish?.())

    expect(screen.getByTestId("state")).toHaveTextContent(
      "Fresh Wednesday data",
    )
  })
})
