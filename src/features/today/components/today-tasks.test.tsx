import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import * as trashNotice from "./task-trash-notice"
import * as completionMotion from "./completion-motion"
import { TodayTasks } from "@/features/today/components/today-tasks"
import { taskCompletionUndoEvent } from "@/features/quests/domain/quest-links"

const navigation = vi.hoisted(() => ({
  prefetch: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}))
const celebrate = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({
  usePathname: () => "/today",
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("@/features/quests/application/actions", () => ({
  classifyQuestAction: vi.fn(),
  completeQuestAction: vi.fn(),
  editQuestScheduleAction: vi.fn(),
  rescheduleMissedQuestAction: vi.fn(),
  softDeleteQuestAction: vi.fn(),
  restoreQuestAction: vi.fn(),
}))

vi.mock(
  "@/features/quests/components/task-completion-celebration-provider",
  () => ({
    useTaskCompletionCelebration: () => celebrate,
  }),
)

afterEach(() => {
  celebrate.mockClear()
  vi.useRealTimers()
})

describe("Today task completion", () => {
  function renderActiveTask() {
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            title: "My tasks",
            cards: [
              {
                id: "study",
                title: "Study chemistry",
                version: 4,
                status: "open",
                priority: "medium",
                timeLabel: "Anytime",
                steps: 0,
              },
            ],
          },
        ]}
      />,
    )
    return screen.getByRole("button", { name: "Clear Study chemistry" })
  }

  it("saves immediately and waits for the card before celebrating", async () => {
    const { completeQuestAction } =
      await import("@/features/quests/application/actions")
    vi.mocked(completeQuestAction).mockResolvedValueOnce({
      ok: true,
      data: { id: "study", version: 5 },
    })
    const motion = Promise.withResolvers<void>()
    const finish = vi
      .spyOn(completionMotion, "finishCompletionMotion")
      .mockReturnValueOnce(motion.promise)
    try {
      const button = renderActiveTask()
      fireEvent.click(button)
      expect(button).toBeDisabled()
      expect(completeQuestAction).toHaveBeenCalledWith({
        questId: "study",
        expectedVersion: 4,
      })
      await vi.waitFor(() => expect(finish).toHaveBeenCalledOnce())
      expect(celebrate).not.toHaveBeenCalled()
      await act(async () => motion.resolve())
      expect(celebrate).toHaveBeenCalledWith(
        expect.objectContaining({ id: "study", version: 5 }),
      )
    } finally {
      finish.mockRestore()
    }
  })

  it("leaves the card available after a conflict or connection failure", async () => {
    const { completeQuestAction } =
      await import("@/features/quests/application/actions")
    vi.mocked(completeQuestAction)
      .mockResolvedValueOnce({
        ok: false,
        error: { code: "CONFLICT", message: "Task changed" },
      })
      .mockRejectedValueOnce(new Error("Disconnected"))
    const button = renderActiveTask()
    for (let attempt = 0; attempt < 2; attempt++) {
      await act(async () => {
        fireEvent.click(button)
      })
      expect(button).toBeEnabled()
      expect(button).toHaveAttribute("data-done", "false")
      expect(celebrate).not.toHaveBeenCalled()
    }
  })
})

describe("TodayTasks missed section", () => {
  const missed = (index: number) => ({
    id: `missed-${index}`,
    priority: "medium" as const,
    status: "failed" as const,
    steps: 0,
    timeLabel: "6:00 AM – 7:00 AM",
    title: `Missed task ${index}`,
    version: 1,
  })

  it("shows the three most recent missed tasks, then the rest on request", () => {
    render(
      <TodayTasks
        empty={false}
        sections={[{ cards: [1, 2, 3, 4, 5].map(missed), title: "Missed" }]}
      />,
    )

    expect(screen.getByText("Missed task 3")).toBeVisible()
    expect(screen.queryByText("Missed task 4")).not.toBeInTheDocument()

    const more = screen.getByRole("button", { name: "Show 2 more" })
    fireEvent.click(more)
    expect(screen.getByText("Missed task 5")).toBeVisible()
    expect(more).toHaveTextContent("Show fewer")

    fireEvent.click(more)
    expect(screen.queryByText("Missed task 5")).not.toBeInTheDocument()
  })

  it("opens the list when the task someone was sent to is further down", () => {
    render(
      <TodayTasks
        empty={false}
        focusedQuestId="missed-5"
        sections={[{ cards: [1, 2, 3, 4, 5].map(missed), title: "Missed" }]}
      />,
    )

    expect(screen.getByText("Missed task 5")).toBeVisible()
  })
})

describe("TodayTasks completed section", () => {
  it("renders a collapsible 'Completed today' section that can be toggled", () => {
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "open-1",
                priority: "high",
                status: "open",
                steps: 0,
                timeLabel: "10:00",
                title: "Active task",
                version: 1,
              },
            ],
            title: "My tasks",
          },
          {
            cards: [
              {
                id: "completed-1",
                priority: "medium",
                status: "completed",
                steps: 0,
                timeLabel: "Any time",
                title: "Finished morning report",
                version: 2,
              },
            ],
            title: "Completed today",
          },
        ]}
      />,
    )

    // Active task and completed task are visible initially
    expect(screen.getByText("Active task")).toBeVisible()
    expect(screen.getByText("Finished morning report")).toBeVisible()

    // The collapse button exists and is expanded
    expect(screen.getByRole("heading", { name: "Done" })).toBeVisible()
    const collapseToggle = screen.getByRole("button", {
      name: "Hide done tasks",
    })
    expect(collapseToggle).toHaveAttribute("aria-expanded", "true")

    // Clicking toggles collapse
    fireEvent.click(collapseToggle)
    expect(collapseToggle).toHaveAttribute("aria-expanded", "false")
    expect(collapseToggle).toHaveAccessibleName("Show done tasks")
    expect(
      screen.queryByText("Finished morning report"),
    ).not.toBeInTheDocument()

    // Clicking again expands it back
    fireEvent.click(collapseToggle)
    expect(collapseToggle).toHaveAttribute("aria-expanded", "true")
    expect(screen.getByText("Finished morning report")).toBeVisible()
  })

  it("renders completed task card with completed status indicator", () => {
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "completed-2",
                priority: "low",
                status: "completed",
                steps: 0,
                timeLabel: "Any time",
                title: "Clean desk",
                version: 1,
              },
            ],
            title: "Completed today",
          },
        ]}
      />,
    )

    expect(screen.getByLabelText("Clean desk completed")).toBeVisible()
    const card = screen.getByLabelText("Clean desk").closest("article")
    expect(card).toHaveAttribute("data-status", "completed")
  })

  it("returns the card once in the confirmed Home list, never under Done", () => {
    const motion = vi.spyOn(completionMotion, "returnCompletedTask")
    const task = {
      id: "returning",
      priority: "medium",
      steps: 0,
      timeLabel: "Any time",
      title: "Return to Upcoming",
    } as const
    const lists = (version?: number) => (
      <>
        <TodayTasks
          bucket="active"
          empty={false}
          sections={
            version
              ? [
                  {
                    title: "My tasks",
                    cards: [{ ...task, status: "open", version }],
                  },
                ]
              : []
          }
        />
        <TodayTasks
          bucket="completed"
          empty={false}
          sections={[
            {
              title: "Completed today",
              cards: [{ ...task, status: "completed", version: 2 }],
            },
          ]}
        />
      </>
    )
    function undo(phase: "started" | "failed" | "confirmed") {
      act(() => {
        window.dispatchEvent(
          new CustomEvent(taskCompletionUndoEvent, {
            detail: {
              questId: task.id,
              phase,
              version: phase === "confirmed" ? 3 : undefined,
            },
          }),
        )
      })
    }
    try {
      const { rerender } = render(lists())
      undo("started")
      expect(screen.queryByRole("article", { name: task.title })).toBeNull()
      undo("failed")
      expect(screen.getByRole("article", { name: task.title })).toHaveAttribute(
        "data-status",
        "completed",
      )
      undo("started")
      undo("confirmed")
      rerender(lists(1))
      expect(motion).not.toHaveBeenCalled()
      rerender(lists(3))
      expect(motion).toHaveBeenCalledWith(
        screen.getByRole("article", { name: task.title }),
      )
      rerender(lists(3))
      expect(motion).toHaveBeenCalledOnce()
    } finally {
      motion.mockRestore()
    }
  })

  it("moves an undone completion back to active tasks immediately", () => {
    const completedList = (version: number) => (
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "completed-undo",
                priority: "medium",
                status: "completed",
                steps: 0,
                timeLabel: "Any time",
                title: "Return immediately",
                version,
              },
            ],
            title: "Completed today",
          },
        ]}
      />
    )
    const { rerender } = render(completedList(2))

    act(() => {
      window.dispatchEvent(
        new CustomEvent(taskCompletionUndoEvent, {
          detail: {
            phase: "started",
            questId: "completed-undo",
          },
        }),
      )
    })

    expect(screen.getByRole("heading", { name: "My tasks" })).toBeVisible()
    expect(
      screen.queryByLabelText("Return immediately completed"),
    ).not.toBeInTheDocument()
    const reopenedCard = screen.getByRole("article", {
      name: "Return immediately",
    })
    expect(reopenedCard).toHaveAttribute("data-status", "open")
    expect(reopenedCard).toHaveAttribute("data-reopening", "true")
    expect(
      screen.getByRole("button", { name: "Clear Return immediately" }),
    ).toBeDisabled()

    act(() => {
      window.dispatchEvent(
        new CustomEvent(taskCompletionUndoEvent, {
          detail: {
            phase: "confirmed",
            questId: "completed-undo",
            version: 3,
          },
        }),
      )
    })

    expect(
      screen.getByRole("article", { name: "Return immediately" }),
    ).toHaveAttribute("data-reopening", "false")
    expect(
      screen.getByRole("button", { name: "Clear Return immediately" }),
    ).toBeEnabled()

    rerender(completedList(4))
    expect(screen.getByLabelText("Return immediately completed")).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Clear Return immediately" }),
    ).not.toBeInTheDocument()
  })

  it("remounts an active card when undo wins the completion refresh race", () => {
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "active-undo-race",
                priority: "high",
                status: "open",
                steps: 0,
                timeLabel: "11:00",
                title: "Fast undo",
                version: 4,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    const originalCard = screen.getByRole("article", { name: "Fast undo" })

    act(() => {
      window.dispatchEvent(
        new CustomEvent(taskCompletionUndoEvent, {
          detail: {
            phase: "started",
            questId: "active-undo-race",
          },
        }),
      )
    })

    const reopenedCard = screen.getByRole("article", { name: "Fast undo" })
    expect(reopenedCard).not.toBe(originalCard)
    expect(reopenedCard).toHaveAttribute("data-reopening", "true")
    expect(reopenedCard).toHaveAttribute("data-status", "open")
  })

  it("keeps classification open after changing task type", async () => {
    const { classifyQuestAction } =
      await import("@/features/quests/application/actions")
    vi.mocked(classifyQuestAction).mockResolvedValueOnce({
      data: { id: "open-1", version: 2 },
      ok: true,
    })

    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "open-1",
                priority: "high",
                status: "open",
                steps: 0,
                timeLabel: "10:00",
                title: "Active task",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    const trigger = screen.getByRole("button", {
      name: /Edit Active task:/i,
    })
    expect(trigger).toBeVisible()

    // Open classification panel
    fireEvent.click(trigger)
    expect(screen.getByLabelText("Edit Active task")).toBeVisible()

    // Select Work type - save without closing the panel
    const workBtn = screen.getByRole("button", { name: /Work/i })
    fireEvent.click(workBtn)

    expect(classifyQuestAction).toHaveBeenCalledWith({
      customType: null,
      expectedVersion: 1,
      questId: "open-1",
      taskType: "work",
    })

    expect(screen.getByLabelText("Edit Active task")).toBeVisible()

    await screen.findByText("Your choice is saved.")
    fireEvent.click(screen.getByRole("button", { name: "Done editing" }))
    expect(screen.queryByLabelText("Edit Active task")).not.toBeInTheDocument()
    expect(screen.getByText("Task updated!")).toBeVisible()
  })

  it("keeps classification open after changing priority", async () => {
    const { classifyQuestAction } =
      await import("@/features/quests/application/actions")
    vi.mocked(classifyQuestAction).mockResolvedValueOnce({
      data: { id: "open-1", version: 2 },
      ok: true,
    })

    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "open-1",
                priority: "low",
                status: "open",
                steps: 0,
                timeLabel: "10:00",
                title: "Active task",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    const trigger = screen.getByRole("button", {
      name: /Edit Active task:/i,
    })
    fireEvent.click(trigger)
    expect(screen.getByLabelText("Edit Active task")).toBeVisible()

    // Priority buttons should be present
    const criticalBtn = screen.getByRole("button", { name: /^Critical$/i })
    expect(criticalBtn).toBeVisible()

    // Click Critical priority
    fireEvent.click(criticalBtn)

    expect(classifyQuestAction).toHaveBeenCalledWith({
      expectedVersion: 1,
      priority: "critical",
      questId: "open-1",
    })

    expect(screen.getByLabelText("Edit Active task")).toBeVisible()
  })

  it("renders a single edit trigger that opens the unified panel with Task type, Priority, and Schedule sections", () => {
    // The card's deadline is a fixed 2026 date; keep it in the future.
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-08-15T00:00:00.000Z"))
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                dateLabel: "Tomorrow",
                id: "open-1",
                priority: "medium",
                startAt: "2026-11-01T09:00:00.000Z",
                dueAt: "2026-11-01T17:00:00.000Z",
                status: "open",
                steps: 2,
                timeLabel: "09:00 – 17:00",
                title: "Unified edit test task",
                version: 1,
              },
            ],
            title: "Today",
          },
        ]}
        timezone="UTC"
      />,
    )

    // Verify there is only one edit button for this task, not two
    const editButtons = screen.getAllByRole("button", {
      name: /Edit Unified edit test task/i,
    })
    expect(editButtons).toHaveLength(1)

    // Schedule meta is displayed statically with icons
    expect(screen.getByText("Tomorrow")).toBeVisible()
    expect(screen.getByText("09:00 – 17:00")).toBeVisible()

    // Open the unified panel
    fireEvent.click(editButtons[0]!)
    const panel = screen.getByLabelText("Edit Unified edit test task")
    expect(panel).toBeVisible()

    // All three sections are present in one unified panel
    expect(screen.getByText("Task type")).toBeVisible()
    expect(screen.getByText("Priority")).toBeVisible()
    expect(screen.getByText("Schedule")).toBeVisible()

    // Schedule inputs are present
    expect(screen.getByLabelText("Start date")).toBeVisible()
    expect(screen.getByLabelText("Due date")).toBeVisible()
    expect(screen.getByText("Times shown in UTC")).toBeVisible()
  })

  it("does not render classification trigger on completed tasks", () => {
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "completed-1",
                priority: "medium",
                status: "completed",
                steps: 0,
                timeLabel: "Any time",
                title: "Finished morning report",
                version: 2,
              },
            ],
            title: "Completed today",
          },
        ]}
      />,
    )

    expect(
      screen.queryByRole("button", {
        name: /Edit Finished morning report:/i,
      }),
    ).not.toBeInTheDocument()
  })

  it("does not steal focus from an active input when sections re-render with focusedQuestId", () => {
    // Create an input in the document and focus it
    const searchInput = document.createElement("input")
    searchInput.type = "search"
    document.body.appendChild(searchInput)
    searchInput.focus()
    expect(document.activeElement).toBe(searchInput)

    const { rerender } = render(
      <TodayTasks
        empty={false}
        focusedQuestId="open-1"
        sections={[
          {
            cards: [
              {
                id: "open-1",
                priority: "high",
                status: "open",
                steps: 0,
                timeLabel: "10:00",
                title: "Active task",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    // Active element must still be searchInput, NOT the task card!
    expect(document.activeElement).toBe(searchInput)

    // Re-render with new sections (like when user types a letter and list is filtered)
    rerender(
      <TodayTasks
        empty={false}
        focusedQuestId="open-1"
        sections={[
          {
            cards: [
              {
                id: "open-1",
                priority: "high",
                status: "open",
                steps: 0,
                timeLabel: "10:00",
                title: "Active task",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    expect(document.activeElement).toBe(searchInput)
    document.body.removeChild(searchInput)
  })

  it("offers immediate Undo for a missed task and restores its original row", async () => {
    const { softDeleteQuestAction, restoreQuestAction } =
      await import("@/features/quests/application/actions")
    let finishDelete:
      | ((value: { data: { id: string; version: number }; ok: true }) => void)
      | undefined
    vi.mocked(softDeleteQuestAction).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishDelete = resolve
        }),
    )

    render(
      <TodayTasks
        empty={false}
        referenceNow="2026-09-06T12:00:00Z"
        sections={[
          {
            cards: [
              {
                dueAt: "2026-09-06T08:00:00Z",
                id: "missed-1",
                priority: "medium",
                status: "failed",
                steps: 0,
                timeLabel: "08:00",
                title: "Bathing",
                version: 1,
              },
            ],
            title: "Missed",
          },
        ]}
      />,
    )

    const trashBtn = screen.getByRole("button", {
      name: "Move missed task Bathing to Trash",
    })
    expect(trashBtn).toBeVisible()

    const card = screen.getByLabelText("Bathing")
    const capture = vi.spyOn(trashNotice, "captureFold")
    try {
      fireEvent.click(trashBtn)
      expect(capture).toHaveBeenCalledWith(card, trashBtn)
    } finally {
      capture.mockRestore()
    }

    // The optimistic UI must not wait for the deliberately unresolved request.
    expect(screen.queryByLabelText("Bathing")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("heading", { name: "Missed" }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole("status", { name: "Moved to Trash" })).toBeVisible()
    expect(screen.getByText("Penalty stays")).toBeVisible()
    expect(softDeleteQuestAction).toHaveBeenCalledWith({
      expectedVersion: 1,
      questId: "missed-1",
    })

    await act(async () => {
      finishDelete?.({
        data: { id: "missed-1", version: 2 },
        ok: true,
      })
    })

    expect(screen.getByRole("status", { name: "Moved to Trash" })).toBeVisible()
    expect(screen.queryByLabelText("Bathing")).not.toBeInTheDocument()

    vi.mocked(restoreQuestAction).mockResolvedValueOnce({
      data: { id: "missed-1", version: 3 },
      ok: true,
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    })
    expect(restoreQuestAction).toHaveBeenCalledWith({
      questId: "missed-1",
      expectedVersion: 2,
    })
    expect(screen.getByLabelText("Bathing")).toBeVisible()
    expect(screen.getByRole("status", { name: "Task restored" })).toBeVisible()
  })

  it("restores an optimistically removed missed task when deletion fails", async () => {
    const { softDeleteQuestAction } =
      await import("@/features/quests/application/actions")
    let failDelete:
      | ((value: {
          error: { code: "INTERNAL_ERROR"; message: string }
          ok: false
        }) => void)
      | undefined
    vi.mocked(softDeleteQuestAction).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          failDelete = resolve
        }),
    )

    render(
      <TodayTasks
        empty={false}
        referenceNow="2026-09-06T12:00:00Z"
        sections={[
          {
            cards: [
              {
                dueAt: "2026-09-06T08:00:00Z",
                id: "missed-rollback",
                priority: "medium",
                status: "failed",
                steps: 0,
                timeLabel: "08:00",
                title: "Retry me",
                version: 1,
              },
            ],
            title: "Missed",
          },
        ]}
      />,
    )

    fireEvent.click(
      screen.getByRole("button", {
        name: "Move missed task Retry me to Trash",
      }),
    )

    expect(screen.queryByLabelText("Retry me")).not.toBeInTheDocument()
    expect(screen.getByRole("status", { name: "Moved to Trash" })).toBeVisible()

    await act(async () => {
      failDelete?.({
        error: { code: "INTERNAL_ERROR", message: "Delete failed" },
        ok: false,
      })
    })

    expect(screen.getByLabelText("Retry me")).toBeVisible()
    expect(screen.getByRole("heading", { name: "Missed" })).toBeVisible()
    expect(
      screen.queryByRole("status", { name: "Moved to Trash" }),
    ).not.toBeInTheDocument()
  })

  it("saves schedule when clicking Done, shows Task updated popup, and omits Save schedule button", async () => {
    const { editQuestScheduleAction } =
      await import("@/features/quests/application/actions")
    vi.mocked(editQuestScheduleAction).mockResolvedValueOnce({
      data: { id: "open-edit", version: 2 },
      ok: true,
    })

    render(
      <div id="app-device-viewport">
        <div className="device-main-viewport">
          <TodayTasks
            empty={false}
            referenceNow="2026-09-07T12:00:00Z"
            timezone="UTC"
            sections={[
              {
                cards: [
                  {
                    id: "open-edit",
                    priority: "high",
                    status: "open",
                    steps: 0,
                    timeLabel: "Any time",
                    title: "Edit me",
                    version: 1,
                  },
                ],
                title: "My tasks",
              },
            ]}
          />
        </div>
      </div>,
    )

    // Open classification/edit panel
    fireEvent.click(screen.getByRole("button", { name: /Edit Edit me:/i }))
    expect(screen.getByLabelText("Edit Edit me")).toBeVisible()

    // Ensure there is no separate "Save schedule" button
    expect(
      screen.queryByRole("button", { name: /Save schedule/i }),
    ).not.toBeInTheDocument()

    // Open Start date picker
    const startDateBtn = screen.getByRole("button", { name: "Start date" })
    fireEvent.click(startDateBtn)

    // Should portal to .device-main-viewport
    expect(
      document.querySelector(".device-main-viewport > .quest-picker-dialog"),
    ).toBeInTheDocument()

    // Pick date
    const todayBtn = screen.getByRole("button", { name: "Today" })
    fireEvent.click(todayBtn)

    // Still no separate "Save schedule" button
    expect(
      screen.queryByRole("button", { name: /Save schedule/i }),
    ).not.toBeInTheDocument()

    // Click Done
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Done editing" }))
    })

    expect(editQuestScheduleAction).toHaveBeenCalledWith(
      expect.objectContaining({
        expectedVersion: 1,
        questId: "open-edit",
      }),
    )
    // Task updated popup is shown
    expect(screen.getByText("Task updated!")).toBeVisible()
    expect(
      screen.getByText("Your changes are saved and updated on Home."),
    ).toBeVisible()
  })

  it("shows Task rescheduled popup when rescheduling a missed task", async () => {
    const { rescheduleMissedQuestAction } =
      await import("@/features/quests/application/actions")
    vi.mocked(rescheduleMissedQuestAction).mockResolvedValueOnce({
      data: { id: "missed-reschedule", version: 2 },
      ok: true,
    })

    render(
      <div id="app-device-viewport">
        <div className="device-main-viewport">
          <TodayTasks
            empty={false}
            referenceNow="2026-09-07T10:00:00Z"
            timezone="UTC"
            sections={[
              {
                cards: [
                  {
                    dueAt: "2026-09-07T09:00:00Z",
                    id: "missed-reschedule",
                    priority: "medium",
                    status: "failed",
                    steps: 0,
                    timeLabel: "09:00",
                    title: "Missed Coding",
                    version: 1,
                  },
                ],
                title: "Missed",
              },
            ]}
          />
        </div>
      </div>,
    )

    // Open reschedule dialog
    fireEvent.click(screen.getByRole("button", { name: "Reschedule" }))
    expect(
      screen.getByRole("heading", { name: "Reschedule task" }),
    ).toBeVisible()
    // Real clock here, so near midnight the line also says "ends next day".
    expect(screen.getByText(/^1 hr · .*times in UTC$/u)).toBeVisible()

    // Click Reschedule task submit button
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reschedule task" }))
    })

    expect(rescheduleMissedQuestAction).toHaveBeenCalledWith(
      expect.objectContaining({
        questId: "missed-reschedule",
      }),
    )

    // Task rescheduled celebration popup is shown
    expect(
      screen.getByRole("heading", { name: "Task rescheduled!" }),
    ).toBeVisible()
    expect(screen.getByText("Timeline updated")).toBeVisible()
    expect(
      screen.getByText(
        "Your task has a fresh future window and is ready on Home. The earlier record remains safely in Progress.",
      ),
    ).toBeVisible()
    expect(
      document.querySelector(".task-created-popup__task"),
    ).toHaveTextContent("Missed Coding")

    // Dismissing popup
    fireEvent.click(screen.getByRole("button", { name: /Continue/i }))
    expect(
      screen.queryByRole("heading", { name: "Task rescheduled!" }),
    ).not.toBeInTheDocument()
  })

  it("opens note only on clicking Note button and returns on clicking Back button", () => {
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                description: "In Morning",
                id: "task-with-note",
                priority: "high",
                status: "open",
                steps: 0,
                timeLabel: "Any time",
                title: "Bathing",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    const noteButton = screen.getByRole("button", {
      name: "View description for Bathing",
    })
    expect(noteButton).toBeVisible()

    const shell = noteButton.closest(".today-card-shell")
    expect(shell).toHaveAttribute("data-details-open", "false")
    expect(shell).not.toHaveAttribute("data-swipeable")

    // Clicking Note button opens note
    fireEvent.click(noteButton)
    expect(shell).toHaveAttribute("data-details-open", "true")
    expect(screen.getByText("In Morning")).toBeVisible()

    // Clicking Back button returns to front
    const backButton = screen.getByRole("button", { name: "Return to Bathing" })
    fireEvent.click(backButton)
    expect(shell).toHaveAttribute("data-details-open", "false")
  })

  it("deletes a swiped task immediately and offers non-modal Undo", async () => {
    const { softDeleteQuestAction, restoreQuestAction } =
      await import("@/features/quests/application/actions")
    vi.mocked(softDeleteQuestAction).mockResolvedValueOnce({
      data: { id: "active-swipe-1", version: 2 },
      ok: true,
    })

    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "active-swipe-1",
                priority: "high",
                status: "open",
                steps: 0,
                timeLabel: "11:00",
                title: "Prepare presentation",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    const card = screen.getByLabelText("Prepare presentation")
    const shell = card.closest(".today-card-shell")
    expect(shell).toHaveAttribute("data-swiped", "false")
    expect(card).toHaveAttribute("data-swipable", "true")

    // Swipe from right to left (diffX = -60px)
    fireEvent.pointerDown(card, { button: 0, clientX: 100, clientY: 10 })
    fireEvent.pointerMove(card, { buttons: 1, clientX: 40, clientY: 10 })
    fireEvent.pointerUp(card)

    // Shell is now swiped open
    expect(shell).toHaveAttribute("data-swiped", "true")

    // Delete button is revealed on the right with an independently animated lid
    const deleteBtn = screen.getByRole("button", {
      name: "Delete active task Prepare presentation",
    })
    expect(deleteBtn).toBeInTheDocument()
    expect(
      deleteBtn.querySelector(".today-card__swipe-lid"),
    ).toBeInTheDocument()
    expect(deleteBtn).toHaveAttribute("title", "Delete task")
    expect(deleteBtn).toHaveTextContent(/^$/u)

    // Click Delete button
    fireEvent.click(deleteBtn)

    // Card is optimistically removed immediately without confirmation dialog
    expect(
      screen.queryByLabelText("Prepare presentation"),
    ).not.toBeInTheDocument()

    // The floating Undo notice never blocks the rest of the page.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(screen.getByRole("status", { name: "Moved to Trash" })).toBeVisible()
    expect(screen.getByText("Restore today")).toBeVisible()
    expect(screen.getByTitle("Prepare presentation")).toHaveTextContent(
      "Prepare presentation",
    )

    // Soft delete action was invoked
    expect(softDeleteQuestAction).toHaveBeenCalledWith({
      expectedVersion: 1,
      questId: "active-swipe-1",
    })

    // Empty state with direct "Create task" action appears immediately without requiring screen refresh
    expect(screen.getByRole("link", { name: "Create task" })).toBeVisible()
    expect(screen.getByText("No active tasks for this date.")).toBeVisible()
    vi.mocked(restoreQuestAction).mockResolvedValueOnce({
      data: { id: "active-swipe-1", version: 3 },
      ok: true,
    })
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    })
    expect(restoreQuestAction).toHaveBeenCalledWith({
      questId: "active-swipe-1",
      expectedVersion: 2,
    })
    expect(screen.getByLabelText("Prepare presentation")).toBeVisible()
    expect(screen.getByRole("status", { name: "Task restored" })).toBeVisible()
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  })

  it("never confirms a pending or failed Undo", async () => {
    const { softDeleteQuestAction, restoreQuestAction } =
      await import("@/features/quests/application/actions")
    vi.mocked(softDeleteQuestAction).mockResolvedValueOnce({
      ok: true,
      data: { id: "retry", version: 2 },
    })
    let fail!: () => void
    vi.mocked(restoreQuestAction).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          fail = () =>
            resolve({
              ok: false,
              error: { code: "INTERNAL_ERROR", message: "Restore failed" },
            })
        }),
    )
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            title: "My tasks",
            cards: [
              {
                id: "retry",
                priority: "medium",
                status: "open",
                steps: 0,
                timeLabel: "11:00",
                title: "Try again",
                version: 1,
              },
            ],
          },
        ]}
      />,
    )
    const card = screen.getByLabelText("Try again")
    fireEvent.pointerDown(card, { button: 0, clientX: 100, clientY: 10 })
    fireEvent.pointerMove(card, { buttons: 1, clientX: 40, clientY: 10 })
    fireEvent.pointerUp(card)
    fireEvent.click(
      screen.getByRole("button", { name: "Delete active task Try again" }),
    )
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Undo" }))
    })
    expect(screen.getByRole("button", { name: "Restoring…" })).toBeDisabled()
    expect(screen.queryByRole("status", { name: "Task restored" })).toBeNull()
    await act(async () => fail())
    expect(screen.queryByRole("status", { name: "Task restored" })).toBeNull()
    expect(screen.queryByLabelText("Try again")).toBeNull()
  })

  it("immediately displays the Create task empty state above missed and completed sections when the last active task is deleted", () => {
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "active-sole-task",
                priority: "high",
                status: "open",
                steps: 0,
                timeLabel: "09:00",
                title: "Sole active task",
                version: 1,
              },
            ],
            title: "My tasks",
          },
          {
            cards: [
              {
                id: "missed-task-1",
                priority: "medium",
                status: "open",
                steps: 0,
                timeLabel: "Yesterday",
                title: "Overdue item",
                version: 1,
              },
            ],
            title: "Missed",
          },
          {
            cards: [
              {
                id: "completed-task-1",
                priority: "low",
                status: "completed",
                steps: 0,
                timeLabel: "Done",
                title: "Finished item",
                version: 1,
              },
            ],
            title: "Completed",
          },
        ]}
      />,
    )

    // Before deletion, the active task is present, and no empty state is shown
    expect(screen.getByLabelText("Sole active task")).toBeVisible()
    expect(
      screen.queryByRole("link", { name: "Create task" }),
    ).not.toBeInTheDocument()

    // Swipe and delete the active task
    const card = screen.getByLabelText("Sole active task")
    fireEvent.pointerDown(card, { button: 0, clientX: 100, clientY: 10 })
    fireEvent.pointerMove(card, { buttons: 1, clientX: 40, clientY: 10 })
    fireEvent.pointerUp(card)

    const deleteBtn = screen.getByRole("button", {
      name: "Delete active task Sole active task",
    })
    fireEvent.click(deleteBtn)

    // Active task is gone
    expect(screen.queryByLabelText("Sole active task")).not.toBeInTheDocument()

    // "Create task" button and empty state are now immediately visible without refresh
    expect(screen.getByRole("link", { name: "Create task" })).toBeVisible()
    expect(screen.getByText("No active tasks for this date.")).toBeVisible()

    // Missed and Completed sections remain visible
    expect(screen.getByText("Overdue item")).toBeVisible()
    expect(screen.getByText("Finished item")).toBeVisible()
    fireEvent.keyDown(window, { key: "Escape" })
    expect(screen.queryByRole("status", { name: "Moved to Trash" })).toBeNull()
    expect(screen.queryByLabelText("Sole active task")).toBeNull()
  })

  it("closes swipe when card is tapped while swiped open", () => {
    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                id: "active-swipe-2",
                priority: "medium",
                status: "open",
                steps: 0,
                timeLabel: "14:00",
                title: "Review code",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    const card = screen.getByLabelText("Review code")
    const shell = card.closest(".today-card-shell")

    // A cancelled drag must not reveal Delete.
    fireEvent.pointerDown(card, { button: 0, clientX: 100, clientY: 10 })
    fireEvent.pointerMove(card, { buttons: 1, clientX: 30, clientY: 10 })
    fireEvent.pointerCancel(card)
    expect(shell).not.toHaveAttribute("data-dragging")
    expect(shell).toHaveAttribute("data-swiped", "false")

    // Touch capture can transfer from the title to the card mid-swipe.
    const title = screen.getByText("Review code")
    fireEvent.pointerDown(title, {
      button: 0,
      clientX: 100,
      clientY: 10,
      pointerType: "touch",
      isPrimary: true,
    })
    fireEvent.pointerMove(title, { buttons: 1, clientX: 30, clientY: 10 })
    fireEvent.lostPointerCapture(title)
    fireEvent.pointerUp(card)
    // Drag release click is consumed so the card stays open
    fireEvent.click(card)
    expect(shell).toHaveAttribute("data-swiped", "true")

    // Tap card to close
    fireEvent.click(card)
    expect(shell).toHaveAttribute("data-swiped", "false")
  })

  it("closes swipe when user taps outside the task card", () => {
    render(
      <div>
        <div data-testid="outside-area">Outside Area</div>
        <TodayTasks
          empty={false}
          sections={[
            {
              cards: [
                {
                  id: "active-swipe-3",
                  priority: "medium",
                  status: "open",
                  steps: 0,
                  timeLabel: "15:00",
                  title: "Deploy app",
                  version: 1,
                },
              ],
              title: "My tasks",
            },
          ]}
        />
      </div>,
    )

    const card = screen.getByLabelText("Deploy app")
    const shell = card.closest(".today-card-shell")

    // Swipe open right-to-left
    fireEvent.pointerDown(card, { button: 0, clientX: 100, clientY: 10 })
    fireEvent.pointerMove(card, { buttons: 1, clientX: 30, clientY: 10 })
    fireEvent.pointerUp(card)
    expect(shell).toHaveAttribute("data-swiped", "true")

    // Click outside
    fireEvent.pointerDown(screen.getByTestId("outside-area"))
    expect(shell).toHaveAttribute("data-swiped", "false")
  })
})
