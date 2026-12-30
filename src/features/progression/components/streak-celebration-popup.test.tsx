import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  StreakCelebrationPopup,
  streakCelebrationDurationMs,
} from "./streak-celebration-popup"
import * as questActions from "@/features/quests/application/actions"

const navigation = vi.hoisted(() => ({
  prefetch: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
}))

vi.mock("@/features/quests/application/actions", () => ({
  reopenQuestAction: vi.fn(),
}))

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
  },
}))

describe("StreakCelebrationPopup", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("keeps manual checks open and displays actual completion dates", () => {
    vi.useFakeTimers()
    const dismiss = vi.fn()
    render(
      <StreakCelebrationPopup
        notice={{
          count: 1,
          details: {
            today: "2026-12-13",
            current: 1,
            best: 9,
            lastClearedLocalDate: "2026-12-13",
            weekDays: Array.from({ length: 7 }, (_, i) => ({
              date: "2026-12-" + String(i + 7).padStart(2, "0"),
              keptStreak: i === 0 || i === 6,
            })),
          },
        }}
        onDismiss={dismiss}
      />,
    )
    const dialog = screen.getByRole("dialog")
    expect(dialog.querySelector("[data-waving]")).toBeNull()
    expect(screen.queryByRole("timer")).toBeNull()
    expect(screen.getByText("9 days")).toBeVisible()
    expect(screen.getByText("You’re all set for today.")).toBeVisible()
    expect(dialog.querySelector('[data-motion="rising"]')).toBeInTheDocument()
    expect(
      screen.getByRole("img", { name: "2026-12-07, completed" }),
    ).toBeVisible()
    expect(
      screen.getByRole("img", { name: "2026-12-13, completed" }),
    ).toHaveAttribute("aria-current", "date")
    expect(dialog.querySelectorAll('[data-complete="true"]')).toHaveLength(2)
    act(() => vi.advanceTimersByTime(9000))
    expect(dismiss).not.toHaveBeenCalled()
  })
  it.each([
    [7, "Week complete"],
    [30, "30-day milestone"],
    [5, "New personal best"],
  ] as const)(
    "celebrates day %i and lets users stop the timer",
    (count, label) => {
      vi.useFakeTimers()
      const dismiss = vi.fn()
      render(
        <StreakCelebrationPopup
          notice={{
            count,
            task: {
              id: "task",
              title: "Read",
              version: 1,
              xpEarned: 20,
              personalBest: true,
            },
          }}
          onDismiss={dismiss}
        />,
      )
      expect(screen.getByText(label)).toBeVisible()
      expect(screen.getByRole("timer")).toHaveTextContent("Closes in 8s")
      act(() => vi.advanceTimersByTime(3000))
      expect(screen.getByRole("timer")).toHaveTextContent("Closes in 5s")
      fireEvent.click(screen.getByRole("button", { name: "Keep open" }))
      expect(screen.getByText("Auto-close off")).toBeVisible()
      act(() => vi.advanceTimersByTime(9000))
      expect(dismiss).not.toHaveBeenCalled()
      fireEvent.click(screen.getByRole("button", { name: "Close streak" }))
      expect(dismiss).toHaveBeenCalledOnce()
    },
  )

  it("shows the fox on an earned streak and closes after eight seconds", () => {
    vi.useFakeTimers()
    const dismiss = vi.fn()
    render(
      <StreakCelebrationPopup
        notice={{
          count: 3,
          task: { id: "read", title: "Read", version: 1, xpEarned: 20 },
        }}
        onDismiss={dismiss}
      />,
    )
    expect(
      screen.getByRole("dialog").querySelector("[data-waving]"),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("dialog").querySelector('[data-motion="earned"]'),
    ).toBeInTheDocument()
    expect(streakCelebrationDurationMs).toBe(8000)
    act(() => vi.advanceTimersByTime(7999))
    expect(dismiss).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(1))
    expect(dismiss).toHaveBeenCalledOnce()
  })

  it("celebrates the first day without advertising zero XP", () => {
    render(
      <StreakCelebrationPopup
        notice={{
          count: 1,
          task: { id: "quick", title: "Quick task", version: 2, xpEarned: 0 },
        }}
        onDismiss={vi.fn()}
      />,
    )
    expect(screen.getByRole("dialog", { name: "1-day streak" })).toBeVisible()
    expect(screen.getByText("1-day streak")).toBeVisible()
    expect(screen.getByText("Quick task")).toBeVisible()
    expect(screen.queryByText("+0 XP")).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Undo completion" }),
    ).toBeVisible()
  })

  it("allows returning to Today while undo is pending", async () => {
    let confirmUndo: (() => void) | undefined
    const undoPromise = new Promise<{
      data: {
        id: string
        version: number
      }
      ok: true
    }>((resolve) => {
      confirmUndo = () =>
        resolve({
          data: {
            id: "streak-task-1",
            version: 2,
          },
          ok: true,
        })
    })

    vi.mocked(questActions.reopenQuestAction).mockReturnValue(
      undoPromise as unknown as ReturnType<
        typeof questActions.reopenQuestAction
      >,
    )
    const onDismiss = vi.fn()
    const user = userEvent.setup()

    render(
      <StreakCelebrationPopup
        notice={{
          count: 5,
          task: {
            currentStreak: 5,
            id: "streak-task-1",
            streakIncreased: true,
            title: "Morning Routine",
            version: 1,
            xpEarned: 35,
          },
        }}
        onDismiss={onDismiss}
      />,
    )

    expect(screen.getByRole("dialog", { name: "5-day streak" })).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Undo completion" }),
    ).toBeVisible()

    // Click Undo
    await user.click(screen.getByRole("button", { name: "Undo completion" }))

    // Optimistically transitions to Streak updated
    expect(
      screen.getByRole("heading", { name: "Streak updated" }),
    ).toBeVisible()
    expect(screen.getByText("Undoing your task completion…")).toBeVisible()

    // Continue button is rendered, enabled, and clickable
    const continueButton = screen.getByRole("button", { name: "Continue" })
    expect(continueButton).toBeVisible()
    expect(continueButton).toBeEnabled()

    // Clicking continue button dismisses the popup and navigates to /today
    await user.click(continueButton)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(navigation.replace).toHaveBeenCalledWith("/today")

    // Confirm background undo finishes cleanly
    confirmUndo?.()
    expect(questActions.reopenQuestAction).toHaveBeenCalledWith({
      expectedVersion: 1,
      questId: "streak-task-1",
    })
  })
})
