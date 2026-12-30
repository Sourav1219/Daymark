import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { BottomTabBar } from "./bottom-tab-bar"
import { NavigationProgress } from "./navigation-progress"

const navigationState = vi.hoisted(() => ({ pathname: "/today", search: "" }))

vi.mock("next/navigation", () => ({
  usePathname: () => navigationState.pathname,
  useSearchParams: () => new URLSearchParams(navigationState.search),
}))

describe("instant navigation feedback", () => {
  beforeEach(() => {
    navigationState.pathname = "/today"
    navigationState.search = ""
    window.history.replaceState(null, "", "/today")
  })

  it("moves the active tab as soon as a tab is tapped", () => {
    const { rerender } = render(<BottomTabBar />)
    const nav = screen.getByRole("navigation")
    const homeIndex = nav.getAttribute("data-active-index")

    fireEvent.click(screen.getByRole("link", { name: "Progress" }))

    expect(screen.getByRole("link", { name: "Progress" })).toHaveAttribute(
      "data-active",
      "true",
    )
    expect(nav.getAttribute("data-active-index")).not.toBe(homeIndex)
    // aria-current still describes the page actually on screen.
    expect(screen.getByRole("link", { name: "Progress" })).not.toHaveAttribute(
      "aria-current",
    )

    navigationState.pathname = "/progress"
    rerender(<BottomTabBar />)
    expect(screen.getByRole("link", { name: "Progress" })).toHaveAttribute(
      "aria-current",
      "page",
    )
  })

  it("shows the progress bar for an in-app link until the URL changes", () => {
    const { container, rerender } = render(
      <>
        <NavigationProgress />
        <a href="/quests">Tasks</a>
        <a href="https://example.com/">Elsewhere</a>
      </>,
    )
    const bar = () => container.querySelector(".navigation-progress")
    expect(bar()).toHaveAttribute("data-active", "false")

    fireEvent.click(screen.getByText("Elsewhere"))
    expect(bar()).toHaveAttribute("data-active", "false")

    fireEvent.click(screen.getByText("Tasks"))
    expect(bar()).toHaveAttribute("data-active", "true")

    navigationState.pathname = "/quests"
    rerender(
      <>
        <NavigationProgress />
        <a href="/quests">Tasks</a>
        <a href="https://example.com/">Elsewhere</a>
      </>,
    )
    expect(bar()).toHaveAttribute("data-active", "false")
  })

  it("ignores links to the page already on screen", () => {
    const { container } = render(
      <>
        <NavigationProgress />
        <a href="/today#top">Top</a>
      </>,
    )
    fireEvent.click(screen.getByText("Top"))
    expect(container.querySelector(".navigation-progress")).toHaveAttribute(
      "data-active",
      "false",
    )
  })
})
