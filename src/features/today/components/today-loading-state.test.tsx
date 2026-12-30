import { render, screen } from "@testing-library/react"
import { describe, expect, it } from "vitest"

import {
  DailyStudyHistoryLoading,
  TodayLoadingState,
} from "./today-loading-state"

describe("TodayLoadingState", () => {
  it("uses a single accessible status shaped like the Today page", () => {
    const { container } = render(<TodayLoadingState />)

    expect(
      screen.getByRole("status", { name: "Loading your day" }),
    ).toBeInTheDocument()
    expect(container.querySelectorAll(".today-day")).toHaveLength(7)
    // The real page's own pieces, so the content lands where they stand.
    expect(container.querySelector(".today-topbar")).not.toBeNull()
    expect(container.querySelector(".today-summary")).not.toBeNull()
    expect(container.querySelectorAll(".today-timeline__row")).toHaveLength(2)
    expect(container.querySelector(".today-focus")).not.toBeNull()
  })

  it("provides an independent fallback for streamed study history", () => {
    render(<DailyStudyHistoryLoading />)

    expect(
      screen.getByRole("status", { name: "Loading study history" }),
    ).toBeInTheDocument()
  })
})
