import { fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { BottomTabBar } from "./bottom-tab-bar"
import { NewTaskProvider } from "./new-task-provider"

const navigationState = vi.hoisted(() => ({
  pathname: "/profile",
  search: "",
}))

vi.mock("next/navigation", () => ({
  usePathname: () => navigationState.pathname,
  useSearchParams: () => new URLSearchParams(navigationState.search),
}))

// The sheet itself has its own tests; here it only has to show it opened.
vi.mock("@/features/today/components/new-task-sheet", () => ({
  NewTaskSheet: ({ open }: { open: boolean }) =>
    open ? <div role="dialog" aria-label="New task" /> : null,
}))

vi.mock("@/features/today/application/home-actions", () => ({
  loadNewTaskOptions: vi.fn(async () => ({ customTypes: [], gates: [] })),
}))

describe("BottomTabBar", () => {
  beforeEach(() => {
    navigationState.pathname = "/profile"
    navigationState.search = ""
  })

  it("exposes Profile as a direct tab instead of a More menu", () => {
    render(<BottomTabBar />)

    expect(screen.getAllByRole("link")).toHaveLength(4)
    expect(
      screen.queryByRole("button", { name: /more/iu }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "href",
      "/profile",
    )
    expect(screen.getByRole("navigation")).toHaveAttribute(
      "data-active-index",
      "3",
    )
  })

  it("has a raised + in the middle, two tabs each side, each labelled", () => {
    const { container } = render(<BottomTabBar />)

    expect(
      screen.getAllByRole("link").map((link) => link.getAttribute("href")),
    ).toEqual(["/today", "/timer", "/progress", "/profile"])
    expect(
      [...container.querySelectorAll(".tab-label")].map((label) =>
        label.textContent?.trim(),
      ),
    ).toEqual(["Home", "Timer", "New", "Progress", "Profile"])
    expect(
      screen.queryByRole("link", { name: "Tasks" }),
    ).not.toBeInTheDocument()
  })

  it("opens the New task sheet from the + on any page", () => {
    render(
      <NewTaskProvider timezone="UTC">
        <BottomTabBar />
      </NewTaskProvider>,
    )

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole("button", { name: "New task" }))
    expect(screen.getByRole("dialog", { name: "New task" })).toBeInTheDocument()

    // While it is open the + is a ×, and a tap on it closes the sheet.
    const close = screen.getByRole("button", { name: "Close New task" })
    expect(close).toHaveAttribute("aria-expanded", "true")
    fireEvent.click(close)
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "New task" })).toHaveAttribute(
      "aria-expanded",
      "false",
    )
    // Opening a sheet is not a page change: Profile stays the current tab.
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "aria-current",
      "page",
    )
  })

  it("keeps primary destinations canonical when another page has a date", () => {
    navigationState.pathname = "/quests"
    navigationState.search = "date=2026-08-13"

    render(<BottomTabBar />)

    expect(screen.getByRole("link", { name: "Progress" })).toHaveAttribute(
      "href",
      "/progress",
    )
    expect(screen.getByRole("link", { name: "Profile" })).toHaveAttribute(
      "href",
      "/profile",
    )
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "href",
      "/today",
    )
  })
})

describe("BottomTabBar signals", () => {
  function serve(body: unknown) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })),
    )
  }

  const stored = new Map<string, string>()

  beforeEach(() => {
    navigationState.pathname = "/today"
    navigationState.search = ""
    stored.clear()
    // The timer keeps each session's mode in localStorage.
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      removeItem: (key: string) => stored.delete(key),
      setItem: (key: string, value: string) => stored.set(key, value),
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("puts a dot on Home while today has missed tasks", async () => {
    navigationState.pathname = "/timer"
    serve({ missedToday: 2, serverNow: new Date().toISOString(), timer: null })
    const { container } = render(<BottomTabBar />)

    expect(
      await screen.findByRole("link", { name: "Home, 2 missed today" }),
    ).toBeInTheDocument()
    expect(container.querySelectorAll(".tab-dot")).toHaveLength(1)
    expect(container.querySelector(".tab-timer-ring")).toBeNull()
  })

  it("rings the Timer while a focus runs, filling toward the block's end", async () => {
    const now = Date.now()
    stored.set("traketo:timer-mode:s1", "pomodoro")
    serve({
      missedToday: 0,
      serverNow: new Date(now).toISOString(),
      timer: {
        accumulatedMs: 0,
        id: "s1",
        // 10 of the Pomodoro's 25 minutes gone.
        lastStartedAt: new Date(now - 10 * 60_000).toISOString(),
        status: "running",
      },
    })
    const { container } = render(<BottomTabBar />)

    expect(
      await screen.findByRole("link", { name: "Timer, focus running" }),
    ).toBeInTheDocument()
    const ring = container.querySelector(".tab-timer-ring")!
    expect(ring).toHaveAttribute("data-kind", "countdown")
    const dash = ring
      .querySelector(".tab-timer-ring__arc")!
      .getAttribute("stroke-dasharray")!
    expect(Number(dash.split(" ")[0])).toBeCloseTo(40, 0)
    expect(container.querySelector(".tab-dot")).toBeNull()
  })

  it("keeps the missed dot on Home until the tasks are dealt with", async () => {
    navigationState.pathname = "/today"
    serve({ missedToday: 3, serverNow: new Date().toISOString(), timer: null })
    const { container } = render(<BottomTabBar />)

    const home = await screen.findByRole("link", {
      name: "Home, 3 missed today",
    })
    expect(home).toHaveAttribute("aria-current", "page")
    expect(container.querySelectorAll(".tab-dot")).toHaveLength(1)
  })

  it("hides the timer ring on the Timer page, which shows the timer", async () => {
    navigationState.pathname = "/timer"
    serve({
      missedToday: 0,
      serverNow: new Date().toISOString(),
      timer: {
        accumulatedMs: 60_000,
        id: "s1",
        lastStartedAt: null,
        status: "paused",
      },
    })
    const fetchSpy = vi.mocked(fetch)
    const { container } = render(<BottomTabBar />)

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled())
    expect(screen.getByRole("link", { name: "Timer" })).toHaveAttribute(
      "aria-current",
      "page",
    )
    expect(container.querySelector(".tab-timer-ring")).toBeNull()
  })
})
