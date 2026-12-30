import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { TimerRoute } from "@/features/timer/components/timer-route"
import type { TimerDashboardView } from "@/features/timer/domain/types"

const navigation = vi.hoisted(() => ({
  prefetch: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  usePathname: () => "/timer",
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("@/features/timer/application/actions", () => ({
  editTimerSubjectAction: vi.fn(),
  pauseTimerAction: vi.fn(),
  resumeTimerAction: vi.fn(),
  startTimerAction: vi.fn(),
  stopTimerAction: vi.fn(),
}))

vi.mock("@/features/timer/components/group-study-panel", () => ({
  GroupStudyPanel: () => <div data-testid="group-study-panel" />,
}))

const baseDashboard: TimerDashboardView = {
  activeSession: null,
  completedCount: 2,
  history: [],
  localDate: "2026-09-05",
  pendingJoinRequest: null,
  serverNow: "2026-09-05T12:00:00.000Z",
  sharedHistory: [],
  sharedSession: null,
  timezone: "UTC",
  totalCompletedMs: 3600000,
}

describe("TimerRoute interval modes", () => {
  beforeEach(() => {
    const values = new Map<string, string>()
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        clear: () => values.clear(),
        getItem: (key: string) => values.get(key) ?? null,
        removeItem: (key: string) => values.delete(key),
        setItem: (key: string, value: string) => values.set(key, value),
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("renders all four interval presets with Pomodoro selected by default", () => {
    render(<TimerRoute initialDashboard={baseDashboard} />)

    expect(screen.getByRole("radio", { name: "Pomodoro" })).toHaveAttribute(
      "aria-checked",
      "true",
    )
    expect(screen.getByRole("radio", { name: "Deep work" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "Break" })).toBeInTheDocument()
    expect(screen.getByRole("radio", { name: "Stopwatch" })).toBeInTheDocument()

    // Ready clock shows 25:00 for Pomodoro
    expect(screen.getByRole("timer")).toHaveTextContent("25:00")
  })

  it("opens in the mode and length last chosen here, from its first render", () => {
    window.localStorage.setItem("traketo:preferred-timer-mode", "deep-work")
    window.localStorage.setItem("traketo:timer-length:deep-work", "30")

    render(<TimerRoute initialDashboard={baseDashboard} />)

    // No waiting: the very first render already shows the saved choice.
    expect(screen.getByRole("radio", { name: "Deep work" })).toHaveAttribute(
      "aria-checked",
      "true",
    )
    expect(screen.getByRole("timer")).toHaveTextContent("30:00")
    expect(
      screen.getByRole("button", { name: /Start Deep work/u }),
    ).toBeInTheDocument()
  })

  it("switches countdown display when selecting another preset", () => {
    render(<TimerRoute initialDashboard={baseDashboard} />)

    // Switch to Deep work
    fireEvent.click(screen.getByRole("radio", { name: "Deep work" }))
    expect(screen.getByRole("timer")).toHaveTextContent("50:00")
    expect(
      screen.getByRole("button", { name: /Start Deep work/i }),
    ).toBeInTheDocument()

    // Switch to Break
    fireEvent.click(screen.getByRole("radio", { name: "Break" }))
    expect(screen.getByRole("timer")).toHaveTextContent("05:00")
    expect(
      screen.getByRole("button", { name: /Start break/i }),
    ).toBeInTheDocument()

    // Switch to Stopwatch
    fireEvent.click(screen.getByRole("radio", { name: "Stopwatch" }))
    expect(screen.getByRole("timer")).toHaveTextContent("00:00")
    expect(
      screen.getByRole("button", { name: /Start stopwatch/i }),
    ).toBeInTheDocument()
  })

  it("says time is up when an active countdown exceeds its target", () => {
    // 25 min = 1,500,000 ms. If accumulatedMs is 1,600,000 ms, it's 100s overtime
    window.localStorage.setItem("traketo:timer-mode:active-1", "pomodoro")

    const activeDashboard: TimerDashboardView = {
      ...baseDashboard,
      activeSession: {
        accumulatedMs: 1600000,
        createdAt: "2026-09-05T12:00:00.000Z",
        endedAt: null,
        id: "active-1",
        lastStartedAt: "2026-09-05T12:00:00.000Z",
        startedAt: "2026-09-05T12:00:00.000Z",
        status: "running",
        subject: "Physics study",
        updatedAt: "2026-09-05T12:26:40.000Z",
        version: 1,
      },
    }

    render(<TimerRoute initialDashboard={activeDashboard} />)

    // Expect overtime status and banner
    expect(screen.getByText("Overtime")).toBeInTheDocument()
    expect(screen.getByText("Time's up. Nice focus.")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: /Take 5m break/i }),
    ).toBeInTheDocument()
  })

  it("sets the length with − and +, remembered per mode", async () => {
    render(<TimerRoute initialDashboard={baseDashboard} />)
    await act(async () => {})

    fireEvent.click(screen.getByRole("button", { name: "5 minutes more" }))
    expect(screen.getByRole("timer")).toHaveTextContent("30:00")
    expect(window.localStorage.getItem("traketo:timer-length:pomodoro")).toBe(
      "30",
    )

    // Breaks move a minute at a time.
    fireEvent.click(screen.getByRole("radio", { name: "Break" }))
    fireEvent.click(screen.getByRole("button", { name: "1 minute less" }))
    expect(screen.getByRole("timer")).toHaveTextContent("04:00")

    // The stopwatch has no length to set.
    fireEvent.click(screen.getByRole("radio", { name: "Stopwatch" }))
    expect(screen.queryByRole("button", { name: /minutes? more/ })).toBeNull()

    fireEvent.click(screen.getByRole("radio", { name: "Pomodoro" }))
    expect(screen.getByRole("timer")).toHaveTextContent("30:00")
  })

  it("offers today's subjects to pick up again and start again", async () => {
    const session = {
      accumulatedMs: 1_500_000,
      createdAt: "2026-09-05T10:00:00.000Z",
      endedAt: "2026-09-05T10:25:00.000Z",
      id: "done-1",
      lastStartedAt: null,
      startedAt: "2026-09-05T10:00:00.000Z",
      status: "completed" as const,
      subject: "Physics problem set",
      updatedAt: "2026-09-05T10:25:00.000Z",
      version: 1,
    }
    render(
      <TimerRoute
        initialDashboard={{ ...baseDashboard, history: [session] }}
      />,
    )
    await act(async () => {})

    const group = screen.getByRole("group", { name: "Pick up again" })
    fireEvent.click(
      screen.getAllByRole("button", { name: "Physics problem set" })[0]!,
    )
    expect(group).toBeInTheDocument()
    expect(screen.getByLabelText("Session subject")).toHaveValue(
      "Physics problem set",
    )
    expect(
      screen.getByRole("button", { name: "Start again: Physics problem set" }),
    ).toBeInTheDocument()
  })

  it("opens a focus view while a session runs", async () => {
    window.localStorage.setItem("traketo:timer-mode:active-2", "pomodoro")
    render(
      <div id="app-device-viewport">
        <TimerRoute
          initialDashboard={{
            ...baseDashboard,
            activeSession: {
              accumulatedMs: 0,
              createdAt: "2026-09-05T12:00:00.000Z",
              endedAt: null,
              id: "active-2",
              lastStartedAt: "2026-09-05T12:00:00.000Z",
              startedAt: "2026-09-05T12:00:00.000Z",
              status: "running",
              subject: "Revise calculus",
              updatedAt: "2026-09-05T12:00:00.000Z",
              version: 1,
            },
          }}
        />
      </div>,
    )
    await act(async () => {})

    fireEvent.click(screen.getByRole("button", { name: "Focus view" }))
    const view = screen.getByRole("dialog", { name: "Focus view" })
    expect(view).toHaveTextContent("Revise calculus")
    expect(screen.getByRole("button", { name: "Pause" })).toHaveFocus()

    fireEvent.click(screen.getByRole("button", { name: "Leave focus view" }))
    expect(screen.queryByRole("dialog", { name: "Focus view" })).toBeNull()
  })

  it("says how much was focused today under the title", () => {
    const { unmount } = render(<TimerRoute initialDashboard={baseDashboard} />)
    expect(screen.getByText("1h focused today")).toBeVisible()
    unmount()

    render(
      <TimerRoute
        initialDashboard={{ ...baseDashboard, totalCompletedMs: 0 }}
      />,
    )
    expect(screen.getByText("No focus yet today")).toBeVisible()
  })
})
