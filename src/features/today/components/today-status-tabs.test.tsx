import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { TodayStatusTabs, todayBucketElementId } from "./today-status-tabs"

/** Fake layout: each element reports the top we give it. */
function placeAt(element: Element, top: number) {
  vi.spyOn(element, "getBoundingClientRect").mockReturnValue({
    bottom: top + 40,
    height: 40,
    left: 0,
    right: 390,
    top,
    width: 390,
    x: 0,
    y: top,
    toJSON: () => ({}),
  })
}

afterEach(() => vi.restoreAllMocks())

describe("TodayStatusTabs", () => {
  it("makes room for larger counts and keeps the exact numbers accessible", () => {
    const { rerender } = render(
      <TodayStatusTabs counts={{ active: 9, missed: 1, completed: 0 }} />,
    )
    const tabs = screen.getByRole("navigation", { name: "Task sections" })
    expect(tabs).not.toHaveAttribute("data-dense")
    rerender(
      <TodayStatusTabs counts={{ active: 9, missed: 10, completed: 105 }} />,
    )
    expect(tabs).toHaveAttribute("data-dense")
    expect(screen.getByRole("button", { name: "Missed 10" })).toBeEnabled()
    expect(screen.getByRole("button", { name: "Done 105" })).toBeEnabled()
    rerender(
      <TodayStatusTabs counts={{ active: 9, missed: 9, completed: 9 }} />,
    )
    expect(tabs).not.toHaveAttribute("data-dense")
  })

  it("keeps Upcoming selected until a later list reaches the tabs row", () => {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0)
      return 0
    })
    const { container } = render(
      <div>
        <div className="today-controls">
          <TodayStatusTabs counts={{ active: 0, completed: 1, missed: 1 }} />
        </div>
        <div data-bucket="active" id={todayBucketElementId("active")} />
        <div data-bucket="missed" id={todayBucketElementId("missed")} />
        <div data-bucket="completed" id={todayBucketElementId("completed")} />
      </div>,
    )
    const controls = container.querySelector(".today-controls")!
    const sections = (["active", "missed", "completed"] as const).map(
      (bucket) => document.getElementById(todayBucketElementId(bucket))!,
    )
    placeAt(controls, 20)
    placeAt(sections[0]!, 80)
    placeAt(sections[1]!, 300)
    placeAt(sections[2]!, 420)

    act(() => {
      fireEvent.scroll(document)
    })
    expect(screen.getByRole("button", { name: /Upcoming/u })).toHaveAttribute(
      "aria-current",
      "true",
    )

    // Missed scrolls up to just under the tabs row.
    placeAt(sections[0]!, -200)
    placeAt(sections[1]!, 70)
    act(() => {
      fireEvent.scroll(document)
    })
    expect(screen.getByRole("button", { name: /Missed/u })).toHaveAttribute(
      "aria-current",
      "true",
    )
  })

  /** A page that can scroll 200px, viewed through a 768px-tall window. */
  function shortPage(scrollTop: () => number) {
    const page = document.scrollingElement ?? document.documentElement
    vi.spyOn(page, "scrollHeight", "get").mockReturnValue(968)
    vi.spyOn(page, "clientHeight", "get").mockReturnValue(768)
    vi.spyOn(page, "scrollTop", "get").mockImplementation(scrollTop)
    vi.spyOn(page, "getBoundingClientRect").mockReturnValue({
      bottom: 768,
      height: 768,
      left: 0,
      right: 390,
      top: 0,
      width: 390,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    })
    vi.spyOn(window, "innerHeight", "get").mockReturnValue(768)
  }

  function renderThreeLists() {
    vi.spyOn(window, "requestAnimationFrame").mockImplementation((cb) => {
      cb(0)
      return 0
    })
    const { container } = render(
      <div>
        <div className="today-controls">
          <TodayStatusTabs counts={{ active: 0, completed: 1, missed: 1 }} />
        </div>
        <div id={todayBucketElementId("active")} />
        <div id={todayBucketElementId("missed")} />
        <div id={todayBucketElementId("completed")} />
      </div>,
    )
    placeAt(container.querySelector(".today-controls")!, 60)
    return (["active", "missed", "completed"] as const).map((bucket) =>
      document.getElementById(todayBucketElementId(bucket))!,
    )
  }

  const lit = () =>
    screen
      .getAllByRole("button")
      .find((tab) => tab.getAttribute("aria-current") === "true")
      ?.textContent?.replace(/\d/gu, "")
      .trim()

  it("on a short page, lights the lists in order as it scrolls, not straight to Done", () => {
    let top = 0
    shortPage(() => top)
    const [active, missed, done] = renderThreeLists()

    // Top of the page: all three lists on screen, Upcoming lit.
    placeAt(active!, 130)
    placeAt(missed!, 400)
    placeAt(done!, 560)
    act(() => {
      fireEvent.scroll(document)
    })
    expect(lit()).toBe("Upcoming")

    // Halfway: Missed, not Done.
    top = 100
    placeAt(active!, 30)
    placeAt(missed!, 300)
    placeAt(done!, 460)
    act(() => {
      fireEvent.scroll(document)
    })
    expect(lit()).toBe("Missed")

    // The bottom: Done.
    top = 200
    placeAt(active!, -70)
    placeAt(missed!, 200)
    placeAt(done!, 360)
    act(() => {
      fireEvent.scroll(document)
    })
    expect(lit()).toBe("Done")
  })

  it("keeps a tapped tab lit while the page scrolls to it, until you scroll yourself", () => {
    let top = 0
    shortPage(() => top)
    const [active, missed, done] = renderThreeLists()
    const scrollIntoView = vi.fn()
    missed!.scrollIntoView = scrollIntoView

    fireEvent.click(screen.getByRole("button", { name: /Missed/u }))
    expect(scrollIntoView).toHaveBeenCalled()

    // The page can only scroll to its end, where Done is on screen too.
    top = 200
    placeAt(active!, -70)
    placeAt(missed!, 200)
    placeAt(done!, 360)
    act(() => {
      fireEvent.scroll(document)
    })
    expect(lit()).toBe("Missed")

    // Scrolling by hand hands the tabs back to the scroll position.
    act(() => {
      fireEvent.wheel(window, { deltaY: 40 })
    })
    expect(lit()).toBe("Done")
  })

  it("shows no badge on an empty list", () => {
    render(<TodayStatusTabs counts={{ active: 2, completed: 0, missed: 0 }} />)
    expect(screen.getByRole("button", { name: "Upcoming 2" })).toBeVisible()
    expect(screen.getByRole("button", { name: "Done" })).toBeVisible()
  })
})
