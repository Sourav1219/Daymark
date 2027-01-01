import { useState } from "react"
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { QuestFormFields } from "@/features/quests/components/quest-form-fields"
import { QuestDatePicker } from "@/features/quests/components/quest-date-picker"
import { QuestTimePicker } from "@/features/quests/components/quest-time-picker"
import { QuestFilterBar } from "@/features/quests/components/quest-filter-bar"
import { QuestActiveBoard } from "@/features/quests/components/quest-active-board"
import { QuestList } from "@/features/quests/components/quest-list"
import { TaskCreatedPopup } from "@/features/quests/components/task-created-popup"
import {
  TaskCompletedPopup,
  taskCompletedResultDurationMs,
} from "@/features/quests/components/task-completed-popup"
import { StreakButton } from "@/features/progression/components/streak-button"
import {
  TaskCompletionCelebrationProvider,
  useTaskCompletionCelebration,
} from "@/features/quests/components/task-completion-celebration-provider"
import { TodayTasks } from "@/features/today/components/today-tasks"
import {
  defaultQuestFilters,
  type QuestView,
} from "@/features/quests/domain/types"

const questActions = vi.hoisted(() => ({
  completeQuestAction: vi.fn(),
  createQuestAction: vi.fn(),
  editQuestAction: vi.fn(),
  permanentlyDeleteQuestAction: vi.fn(),
  reopenQuestAction: vi.fn(),
  reorderQuestsAction: vi.fn(),
  restoreQuestAction: vi.fn(),
  restoreQuestWithScheduleAction: vi.fn(),
  softDeleteQuestAction: vi.fn(),
}))
const navigation = vi.hoisted(() => ({
  prefetch: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
}))
vi.mock("@/features/quests/application/actions", () => questActions)

vi.mock("@/features/offline/components/offline-provider", () => ({
  useOptionalOffline: () => null,
  useOffline: () => ({
    isOffline: false,
    pendingCount: 0,
    offlineCompletedIds: new Set(),
    queueCompletion: vi.fn(),
    snapshotQuests: vi.fn().mockResolvedValue(undefined),
  }),
}))

vi.mock("next/navigation", () => ({
  usePathname: () => "/quests",
  useRouter: () => navigation,
  useSearchParams: () => new URLSearchParams(),
}))

function quest(id: string, parentTaskId: string | null = null): QuestView {
  return {
    completedAt: null,
    deletedAt: null,
    description: "",
    dueAt: null,
    gateName: null,
    id,
    labels: [],
    parentTaskId,
    position: 0,
    priority: "medium",
    projectId: null,
    recurrenceOccurrenceAt: null,
    recurrenceRule: null,
    recurrenceSequence: null,
    recurrenceSeriesId: null,
    recurrenceTimezone: null,
    startAt: null,
    status: "open",
    subquestCount: 0,
    title: `Quest ${id}`,
    version: 1,
  }
}

function CompletionUnmountHarness() {
  const [visible, setVisible] = useState(true)
  const showCompletion = useTaskCompletionCelebration()

  if (!visible) return <p>Completion source unmounted</p>

  return (
    <button
      onClick={() => {
        showCompletion({
          caughtUpCount: 4,
          id: "last-task",
          title: "Last visible task",
          version: 2,
          xpEarned: 50,
        })
        setVisible(false)
      }}
      type="button"
    >
      Complete last task
    </button>
  )
}

describe("Quest organisation controls", () => {
  it("keeps the completion celebration mounted after its source unmounts", async () => {
    const user = userEvent.setup()

    render(
      <TaskCompletionCelebrationProvider>
        <CompletionUnmountHarness />
      </TaskCompletionCelebrationProvider>,
    )

    await user.click(screen.getByRole("button", { name: "Complete last task" }))

    expect(screen.getByText("Completion source unmounted")).toBeVisible()
    expect(
      screen.getByRole("dialog", { name: "You’re all caught up!" }),
    ).toBeVisible()
    expect(screen.getByText("4 of 4 tasks complete")).toBeVisible()
    expect(screen.getByRole("timer")).toHaveTextContent("Closes in 8s")
    expect(screen.getByText("+50 XP")).toBeVisible()
    expect(document.querySelector("[data-reaction]")).toBeNull()
  })

  it("plays a non-blocking fox reaction for an ordinary Today task", async () => {
    questActions.completeQuestAction.mockResolvedValue({
      data: {
        id: "today-task",
        progression: { totalXp: 35, xpDelta: 35 },
        version: 2,
      },
      ok: true,
    })
    const user = userEvent.setup()

    render(
      <TaskCompletionCelebrationProvider>
        <TodayTasks
          empty={false}
          sections={[
            {
              cards: [
                {
                  id: "today-task",
                  priority: "high",
                  status: "open" as const,
                  steps: 0,
                  timeLabel: "Anytime",
                  title: "Morning workout",
                  version: 1,
                },
              ],
              title: "My tasks",
            },
          ]}
        />
      </TaskCompletionCelebrationProvider>,
    )

    expect(screen.getByText("high", { exact: true })).toBeVisible()
    expect(screen.getByRole("article")).toHaveAttribute("data-priority", "high")

    await user.click(
      screen.getByRole("button", { name: "Clear Morning workout" }),
    )

    expect(await screen.findByRole("status")).toHaveTextContent(
      "Morning workout complete",
    )
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(document.querySelector("[data-reaction]")).toHaveAttribute(
      "aria-hidden",
      "true",
    )
    expect(screen.getByText("+35 XP")).toBeVisible()
    await user.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(document.querySelector("[data-reaction]")).toBeNull()
  })

  it("opens the streak celebration when completion grows the streak", async () => {
    questActions.completeQuestAction.mockResolvedValue({
      data: {
        id: "streak-task",
        progression: {
          caughtUpCount: 1,
          currentStreak: 5,
          rank: "E",
          rankAdvanced: false,
          streakIncreased: true,
          timezone: "UTC",
          totalXp: 70,
          xpDelta: 35,
        },
        version: 2,
      },
      ok: true,
    })
    const user = userEvent.setup()

    render(
      <TaskCompletionCelebrationProvider>
        <TodayTasks
          empty={false}
          sections={[
            {
              cards: [
                {
                  id: "streak-task",
                  priority: "high",
                  status: "open" as const,
                  steps: 0,
                  timeLabel: "Anytime",
                  title: "Keep the streak alive",
                  version: 1,
                },
              ],
              title: "My tasks",
            },
          ]}
        />
      </TaskCompletionCelebrationProvider>,
    )

    await user.click(
      screen.getByRole("button", { name: "Clear Keep the streak alive" }),
    )

    expect(
      await screen.findByRole("dialog", { name: "5-day streak" }),
    ).toBeVisible()
    expect(screen.getByText("2 days to a full week.")).toBeVisible()
    expect(screen.getByText("+35 XP")).toBeVisible()
    expect(screen.queryByText("You’re all caught up!")).not.toBeInTheDocument()
    expect(document.querySelector("[data-reaction]")).toBeNull()
    expect(screen.getByRole("button", { name: "Done" })).toBeVisible()
  })

  it("opens the current streak celebration from the Home streak button", async () => {
    const user = userEvent.setup()

    render(
      <TaskCompletionCelebrationProvider>
        <StreakButton streak={4} />
      </TaskCompletionCelebrationProvider>,
    )

    await user.click(screen.getByRole("button", { name: "View 4 day streak" }))

    expect(screen.getByRole("dialog", { name: "4-day streak" })).toBeVisible()
    expect(
      screen.getByText("Complete a task today to keep your streak going."),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Undo completion" }),
    ).not.toBeInTheDocument()
  })

  it("keeps a missed Today task visible until it is moved to Trash", async () => {
    questActions.softDeleteQuestAction.mockResolvedValue({
      data: { id: "expired-task", version: 3 },
      ok: true,
    })
    const user = userEvent.setup()

    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                dueAt: "2020-01-01T10:00:00.000Z",
                id: "expired-task",
                priority: "medium",
                status: "failed",
                steps: 0,
                timeLabel: "Yesterday · 2:00 PM – 3:30 PM",
                title: "Expired task",
                version: 2,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    expect(await screen.findByText("Missed")).toBeVisible()
    expect(screen.getByRole("article")).toHaveAttribute("data-status", "failed")
    const discard = screen.getByRole("button", {
      name: "Move missed task Expired task to Trash",
    })
    expect(discard).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Clear Expired task" }),
    ).not.toBeInTheDocument()

    await user.click(discard)
    expect(questActions.softDeleteQuestAction).toHaveBeenCalledWith({
      expectedVersion: 2,
      questId: "expired-task",
    })
    expect(screen.queryByRole("article")).not.toBeInTheDocument()
    expect(
      screen.getByRole("status", { name: "Moved to Trash" }),
    ).toHaveTextContent("Expired task")
  })

  it("reopens a task when completion is undone", async () => {
    expect(taskCompletedResultDurationMs).toBe(8_000)
    let confirmUndo: (() => void) | undefined
    const undoRequest = new Promise<{
      data: {
        id: string
        progression: { totalXp: number; xpDelta: number }
        version: number
      }
      ok: true
    }>((resolve) => {
      confirmUndo = () =>
        resolve({
          data: {
            id: "completed-task",
            progression: { totalXp: 0, xpDelta: -35 },
            version: 3,
          },
          ok: true,
        })
    })
    questActions.reopenQuestAction.mockReturnValue(undoRequest)
    const onDismiss = vi.fn()
    const user = userEvent.setup()

    render(
      <TaskCompletedPopup
        onDismiss={onDismiss}
        reaction="star"
        task={{
          id: "completed-task",
          title: "Morning workout",
          version: 2,
          xpEarned: 35,
        }}
      />,
    )

    expect(screen.getByText("+35 XP")).toBeVisible()
    const refreshCallsBeforeUndo = navigation.refresh.mock.calls.length
    await user.click(screen.getByRole("button", { name: "Undo completion" }))
    expect(screen.getByText("Completion undone")).toBeVisible()
    expect(document.querySelector("[data-reaction]")).toBeNull()
    expect(navigation.refresh).toHaveBeenCalledTimes(refreshCallsBeforeUndo)
    expect(navigation.prefetch).toHaveBeenCalledWith("/today")

    const continueButton = screen.getByRole("button", { name: "Continue" })
    expect(continueButton).toBeEnabled()
    await user.click(continueButton)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(navigation.replace).toHaveBeenCalledWith("/today")

    expect(questActions.reopenQuestAction).toHaveBeenCalledWith({
      expectedVersion: 2,
      questId: "completed-task",
    })
    confirmUndo?.()
    await waitFor(() =>
      expect(navigation.refresh).toHaveBeenCalledTimes(
        refreshCallsBeforeUndo + 1,
      ),
    )
  })

  it("undoes a newly created task from the centered confirmation", async () => {
    questActions.softDeleteQuestAction.mockResolvedValue({
      data: { id: "new-task", version: 2 },
      ok: true,
    })
    const user = userEvent.setup()

    render(
      <TaskCreatedPopup
        onDismiss={vi.fn()}
        task={{ id: "new-task", title: "Morning walk", version: 1 }}
      />,
    )

    expect(screen.getByText("Task created!")).toBeVisible()
    expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute(
      "href",
      "/today?task=new-task",
    )
    expect(navigation.prefetch).toHaveBeenCalledWith("/today?task=new-task")
    await user.click(screen.getByRole("button", { name: "Undo creation" }))

    await waitFor(() =>
      expect(questActions.softDeleteQuestAction).toHaveBeenCalledWith({
        expectedVersion: 1,
        questId: "new-task",
      }),
    )
    expect(await screen.findByText("Creation undone")).toBeVisible()
  })

  it("includes scheduled date and refreshes page when continuing from task created popup", async () => {
    const user = userEvent.setup()
    const onDismiss = vi.fn()

    render(
      <TaskCreatedPopup
        onDismiss={onDismiss}
        task={{
          date: "2026-09-17",
          id: "scheduled-task",
          title: "Study session",
          version: 1,
        }}
      />,
    )

    const continueLink = screen.getByRole("link", { name: "Continue" })
    expect(continueLink).toHaveAttribute(
      "href",
      "/today?date=2026-09-17&task=scheduled-task",
    )
    expect(navigation.prefetch).toHaveBeenCalledWith(
      "/today?date=2026-09-17&task=scheduled-task",
    )

    const refreshCallsBefore = navigation.refresh.mock.calls.length
    await user.click(continueLink)
    expect(onDismiss).toHaveBeenCalledTimes(1)
    expect(navigation.refresh).toHaveBeenCalledTimes(refreshCallsBefore + 1)
  })

  it("keeps creation off the list and returns to the current Home day", async () => {
    let finishCreation: (() => void) | undefined
    questActions.createQuestAction.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishCreation = () =>
            resolve({ data: { id: "created-task", version: 1 }, ok: true })
        }),
    )
    const user = userEvent.setup()

    render(
      <QuestActiveBoard
        attachmentsByQuest={{}}
        deletedQuests={[]}
        gates={[]}
        labels={[]}
        parentOptions={[]}
        quests={[]}
        storageAvailable
        timezone="UTC"
      />,
    )

    expect(screen.getByText("Nothing added yet today")).toBeVisible()
    await user.type(screen.getByLabelText("Task title"), "Invisible draft")
    await user.click(screen.getByRole("button", { name: "Create Task" }))

    expect(screen.getByRole("button", { name: "Creating Task" })).toBeDisabled()
    expect(
      screen.queryByRole("article", { name: "Invisible draft" }),
    ).not.toBeInTheDocument()

    finishCreation?.()
    const createdDialog = await screen.findByRole("dialog", {
      name: "Task created!",
    })
    expect(createdDialog).toBeVisible()
    expect(
      within(createdDialog).getByRole("link", { name: "Continue" }),
    ).toHaveAttribute("href", "/today?task=created-task")
    // The header line counts it at once, before the page reloads.
    expect(screen.getByText("1 added today ·")).toBeVisible()
    expect(
      screen.getByText("Invisible draft", {
        selector: ".quest-overview__added-title",
      }),
    ).toBeVisible()
  })

  it("says what was added today under New task", () => {
    render(
      <QuestActiveBoard
        addedToday={{ count: 2, lastTitle: "Pay the electricity bill" }}
        attachmentsByQuest={{}}
        deletedQuests={[]}
        gates={[]}
        labels={[]}
        parentOptions={[]}
        quests={[]}
        storageAvailable
        timezone="UTC"
      />,
    )
    expect(screen.getByText("2 added today ·")).toBeVisible()
    expect(screen.getByText("Pay the electricity bill")).toBeVisible()
  })

  it("shows New task with Trash a button away, keeping task cards off the page", async () => {
    const user = userEvent.setup()

    render(
      <QuestActiveBoard
        attachmentsByQuest={{}}
        deletedQuests={[
          {
            ...quest("recoverable"),
            deletedAt: "2026-08-13T09:00:00.000Z",
          },
        ]}
        gates={[]}
        labels={[]}
        parentOptions={[]}
        quests={[quest("visible-task"), quest("another-task")]}
        referenceNow="2026-08-13T12:00:00.000Z"
        storageAvailable
        timezone="UTC"
      />,
    )

    // New task is the page: just its title (the date lives on Home), with
    // Trash as a button.
    expect(
      screen.getByRole("heading", { level: 1, name: "New task" }),
    ).toBeVisible()
    expect(screen.queryByText("Thursday, 13 August")).toBeNull()
    expect(
      screen.getByLabelText("Task title", { selector: "#create-quest-title" }),
    ).toBeVisible()
    expect(screen.getByRole("button", { name: "Create Task" })).toBeVisible()
    expect(screen.queryByText("Quest visible-task")).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", {
        name: "Drag Quest visible-task to reorder",
      }),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole("tab")).not.toBeInTheDocument()

    // Trash opens in place, with its count, and focus moves to its title.
    const trashButton = screen.getByRole("button", { name: "Trash, 1 task" })
    expect(screen.getByText("Quest recoverable")).not.toBeVisible()
    await user.click(trashButton)
    const trashHeading = screen.getByRole("heading", {
      level: 1,
      name: "Trash",
    })
    expect(trashHeading).toHaveFocus()
    expect(screen.getByText("1 task")).toBeVisible()
    expect(screen.getByText("Quest recoverable")).toBeVisible()

    // Back returns to New task.
    await user.click(screen.getByRole("button", { name: "Back to New task" }))
    expect(
      screen.getByRole("heading", { level: 1, name: "New task" }),
    ).toHaveFocus()
    expect(
      within(screen.getByRole("region", { name: "New task" })).getByLabelText(
        "Task title",
        { selector: "#create-quest-title" },
      ),
    ).toBeVisible()
    expect(screen.queryByText("Quest visible-task")).not.toBeInTheDocument()
  })

  it("provides Trash access and restoration in QuestList deleted mode", async () => {
    let confirmRestore: (() => void) | undefined
    const restoreRequest = new Promise<{
      data: { id: string; version: number }
      ok: true
    }>((resolve) => {
      confirmRestore = () =>
        resolve({ data: { id: "recoverable", version: 2 }, ok: true })
    })

    questActions.permanentlyDeleteQuestAction
      .mockResolvedValueOnce({
        ok: false,
        error: {
          code: "CONFLICT",
          message: "The task changed. Refresh and try again.",
        },
      })
      .mockResolvedValueOnce({
        data: { id: "recoverable", version: 2 },
        ok: true,
      })
    questActions.restoreQuestWithScheduleAction.mockReturnValue(restoreRequest)
    const user = userEvent.setup()

    render(
      <QuestList
        emptyDescription="Trash is empty"
        emptyTitle="Trash is empty"
        gates={[]}
        mode="deleted"
        parentOptions={[]}
        quests={[
          {
            ...quest("recoverable"),
            deletedAt: "2026-08-13T09:00:00.000Z",
          },
        ]}
        referenceNow="2026-08-13T12:00:00.000Z"
        storageAvailable
        timezone="UTC"
      />,
    )

    expect(screen.getByText("Quest recoverable")).toBeVisible()
    const today = screen.getByRole("region", { name: "Deleted today" })
    expect(within(today).getByText("1")).toBeVisible()
    expect(within(today).getByText("Restore before midnight")).toBeVisible()
    expect(
      screen.getByText("Tasks are permanently deleted after 30 days."),
    ).toBeVisible()

    const trashRow = screen.getByRole("article", {
      name: "Quest recoverable",
    })
    expect(trashRow).toHaveClass("trash-row")
    expect(within(trashRow).getByText("Personal · 9:00 AM")).toBeVisible()
    expect(
      within(trashRow).getByRole("button", { name: "Restore task" }),
    ).toBeVisible()
    expect(
      within(trashRow).getByRole("button", { name: "Delete task forever" }),
    ).toBeVisible()

    await user.click(
      screen.getByRole("button", { name: "Delete task forever" }),
    )
    const deleteDialog = screen.getByRole("alertdialog", {
      name: "Delete task forever?",
    })
    expect(deleteDialog).toHaveClass("permanent-delete-dialog")
    expect(deleteDialog).toHaveTextContent("Quest recoverable")
    expect(deleteDialog).toHaveTextContent("Personal · Deleted at 9:00 AM")
    expect(deleteDialog).toHaveTextContent(
      "You won’t be able to restore this task.",
    )
    const cancel = within(deleteDialog).getByRole("button", { name: "Cancel" })
    expect(cancel).toHaveFocus()
    await user.click(cancel)
    expect(questActions.permanentlyDeleteQuestAction).not.toHaveBeenCalled()
    await user.click(
      within(trashRow).getByRole("button", { name: "Delete task forever" }),
    )
    const reopened = screen.getByRole("alertdialog", {
      name: "Delete task forever?",
    })
    await user.click(
      within(reopened).getByRole("button", { name: "Delete forever" }),
    )
    expect(await within(reopened).findByRole("alert")).toHaveTextContent(
      "The task changed. Refresh and try again.",
    )
    expect(screen.queryByText("Task deleted")).not.toBeInTheDocument()
    await user.click(
      within(reopened).getByRole("button", { name: "Delete forever" }),
    )
    expect(questActions.permanentlyDeleteQuestAction).toHaveBeenCalledWith({
      expectedVersion: 1,
      questId: "recoverable",
    })
    expect(await screen.findByText("Task deleted")).toBeVisible()
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()

    await user.click(screen.getByRole("button", { name: "Restore task" }))
    const restoreTimeline = screen.getByRole("alertdialog", {
      name: "Restore for today",
    })
    const restoreForm = within(restoreTimeline)
    expect(restoreTimeline).toBeVisible()
    // Restoring is today-only: no day switch, just From and To.
    expect(restoreForm.queryByRole("group", { name: "Day" })).toBeNull()
    expect(restoreForm.getByLabelText("Start time · UTC")).toHaveValue("12:15")
    expect(restoreForm.getByLabelText("Due time · UTC")).toHaveValue("1:15")
    expect(restoreForm.getByText("1 hr · before midnight, UTC")).toBeVisible()
    const refreshCallsBeforeRestore = navigation.refresh.mock.calls.length
    await user.click(screen.getByRole("button", { name: "Restore to Home" }))
    expect(navigation.prefetch).toHaveBeenCalledWith("/today")
    expect(navigation.replace).toHaveBeenCalledWith("/today")
    expect(navigation.refresh).toHaveBeenCalledTimes(refreshCallsBeforeRestore)
    expect(questActions.restoreQuestWithScheduleAction).toHaveBeenCalledWith({
      dueAt: "2026-08-13T13:15",
      expectedVersion: 1,
      questId: "recoverable",
      startAt: "2026-08-13T12:15",
    })
    confirmRestore?.()
    await waitFor(() =>
      expect(navigation.refresh).toHaveBeenCalledTimes(
        refreshCallsBeforeRestore + 1,
      ),
    )
    expect(screen.queryByText("Task restored!")).not.toBeInTheDocument()
  })

  it("keeps a task deletable after its local restore day ends", async () => {
    render(
      <QuestList
        emptyDescription="Trash is empty"
        emptyTitle="Trash is empty"
        mode="deleted"
        quests={[
          {
            ...quest("expired-copy"),
            deletedAt: "2026-08-12T23:30:00.000Z",
          },
        ]}
        referenceNow="2026-08-13T12:00:00.000Z"
        timezone="UTC"
      />,
    )

    const earlier = screen.getByRole("region", { name: "Earlier" })
    expect(within(earlier).getByText("Restore window closed")).toBeVisible()
    expect(within(earlier).getByText("Personal · Yesterday")).toBeVisible()
    expect(
      screen.queryByRole("region", { name: "Deleted today" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Restore task" }),
    ).not.toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Delete task forever" }),
    ).toBeVisible()
  })

  it("shows a direct Create task action on an empty current Home", () => {
    render(<TodayTasks empty sections={[]} />)

    expect(screen.getByRole("link", { name: "Create task" })).toHaveAttribute(
      "href",
      "/today#new-task",
    )
  })

  it("keeps notes off the task front and exposes an accessible flip control", async () => {
    const user = userEvent.setup()
    const description =
      "Bring the draft, review the open questions, and capture next steps."

    render(
      <TodayTasks
        empty={false}
        sections={[
          {
            cards: [
              {
                description,
                id: "task-with-note",
                priority: "medium",
                status: "open",
                steps: 0,
                timeLabel: "5:00 PM – 6:00 PM",
                title: "Planning session",
                version: 1,
              },
              {
                id: "task-without-note",
                priority: "low",
                status: "open",
                steps: 0,
                timeLabel: "Anytime",
                title: "Quick task",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    expect(
      screen.getByRole("button", {
        name: "View description for Planning session",
      }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", {
        name: /View description for Quick task/u,
      }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: "Return to Planning session" }),
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", {
        name: "View description for Planning session",
      }),
    )

    expect(
      screen.getByRole("article", { name: "Planning session description" }),
    ).toBeVisible()
    expect(screen.getByText(description)).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Return to Planning session" }),
    ).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Clear Planning session" }),
    ).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "Return to Planning session" }),
    )

    expect(
      screen.getByRole("article", { name: "Planning session" }),
    ).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Clear Planning session" }),
    ).toBeVisible()
  })

  it("focuses the exact Home task requested by a notification", async () => {
    render(
      <TodayTasks
        empty={false}
        focusedQuestId="notification-target"
        sections={[
          {
            cards: [
              {
                id: "notification-target",
                priority: "medium",
                status: "open",
                steps: 0,
                timeLabel: "5:00 PM – 6:00 PM",
                title: "Notification target",
                version: 1,
              },
              {
                id: "untouched-task",
                priority: "low",
                status: "open",
                steps: 0,
                timeLabel: "7:00 PM – 8:00 PM",
                title: "Untouched task",
                version: 1,
              },
            ],
            title: "My tasks",
          },
        ]}
      />,
    )

    const task = screen.getByRole("article", { name: "Notification target" })
    const untouchedTask = screen.getByRole("article", {
      name: "Untouched task",
    })
    await waitFor(() => expect(task).toHaveFocus())
    expect(task).toHaveAttribute("data-glowing", "true")
    expect(untouchedTask).toHaveAttribute("data-glowing", "false")
    expect(task).toHaveAttribute("id", "today-task-notification-target")
    await waitFor(() => expect(task).toHaveAttribute("data-glowing", "false"), {
      timeout: 1_500,
    })
  })

  it("removes notification focus after completing its Home task", async () => {
    const user = userEvent.setup()
    navigation.replace.mockClear()
    questActions.completeQuestAction.mockResolvedValue({
      data: {
        id: "notification-target",
        progression: { totalXp: 35, xpDelta: 35 },
        version: 2,
      },
      ok: true,
    })
    window.history.replaceState(
      null,
      "",
      "/today?date=2026-08-14&task=notification-target",
    )

    render(
      <TaskCompletionCelebrationProvider>
        <TodayTasks
          empty={false}
          focusedQuestId="notification-target"
          sections={[
            {
              cards: [
                {
                  id: "notification-target",
                  priority: "medium",
                  status: "open",
                  steps: 0,
                  timeLabel: "5:00 PM – 6:00 PM",
                  title: "Notification target",
                  version: 1,
                },
              ],
              title: "My tasks",
            },
          ]}
        />
      </TaskCompletionCelebrationProvider>,
    )

    await user.click(
      screen.getByRole("button", { name: "Clear Notification target" }),
    )

    await waitFor(() =>
      expect(navigation.replace).toHaveBeenCalledWith(
        "/today?date=2026-08-14",
        { scroll: false },
      ),
    )
  })

  it("shows a historical Home task without a copy action", () => {
    render(
      <TodayTasks
        empty={false}
        historical
        sections={[
          {
            cards: [
              {
                id: "historical-copy",
                priority: "medium",
                status: "completed",
                steps: 0,
                timeLabel: "Anytime",
                title: "Historical work",
                version: 2,
              },
            ],
            title: "Completed",
          },
        ]}
      />,
    )

    expect(screen.getByLabelText("Historical work completed")).toBeVisible()
    expect(
      screen.queryByRole("button", { name: /Create a copy/u }),
    ).not.toBeInTheDocument()
  })

  it("preserves existing list and parent IDs invisibly in the Home editor", () => {
    render(
      <QuestFormFields
        inSheet
        variant="edit-sheet"
        defaults={{
          description: "",
          dueAt: null,
          gateName: "Archived Gate",
          parentTaskId: "00000000-0000-4000-8000-000000000001",
          priority: "medium",
          projectId: "00000000-0000-4000-8000-000000000002",
          startAt: null,
          title: "Filtered child",
        }}
        gates={[]}
        idPrefix="preserve"
      />,
    )

    expect(screen.queryByLabelText("List")).toBeNull()
    expect(
      document.querySelector('input[type="hidden"][name="projectId"]'),
    ).toHaveValue("00000000-0000-4000-8000-000000000002")
    expect(screen.queryByLabelText("Parent task")).not.toBeInTheDocument()
    expect(document.querySelector('input[name="parentTaskId"]')).toHaveValue(
      "00000000-0000-4000-8000-000000000001",
    )
  })

  it("renders classification options and sets taskType in form with custom support", async () => {
    const user = userEvent.setup()

    render(
      <QuestFormFields
        idPrefix="classification"
        timezone="UTC"
        variant="create"
      />,
    )

    // Priority and Type are two compact selects under When.
    const priority = screen.getByRole("combobox", { name: "Priority" })
    const type = screen.getByRole("combobox", { name: "Type" })
    expect(within(priority).getAllByRole("option")).toHaveLength(4)
    expect(priority).toHaveValue("medium")
    // Four types and "No type", which is where a new task starts.
    expect(within(type).getAllByRole("option")).toHaveLength(5)
    expect(type).toHaveValue("")
    expect(screen.queryByRole("group", { name: "Effort" })).toBeNull()

    await user.selectOptions(type, "work")
    expect(type).toHaveValue("work")

    await user.selectOptions(type, "custom")
    expect(screen.getByPlaceholderText("Enter custom task type…")).toBeVisible()
  })

  it("names the Custom segment after the type and offers names used before", async () => {
    const user = userEvent.setup()

    render(
      <QuestFormFields
        customTypes={["Errands", "Fitness"]}
        idPrefix="custom-names"
        timezone="UTC"
        variant="create"
      />,
    )

    const type = screen.getByRole("combobox", { name: "Type" })
    await user.selectOptions(type, "custom")
    const usedBefore = screen.getByRole("group", { name: "Used before" })
    await user.click(
      within(usedBefore).getByRole("button", { name: "Errands" }),
    )

    expect(screen.getByPlaceholderText("Enter custom task type…")).toHaveValue(
      "Errands",
    )
    expect(
      within(usedBefore).getByRole("button", { name: "Errands" }),
    ).toHaveAttribute("aria-pressed", "true")
    // The Type select now reads the type's name.
    expect(type).toHaveValue("custom")
    expect(
      type.closest(".quest-select")?.querySelector(".quest-select__value"),
    ).toHaveTextContent("Errands")
  })

  it("sets When as Day and From → To, or Anytime, and keeps priority explicit", async () => {
    const user = userEvent.setup()

    const { container } = render(
      <QuestFormFields idPrefix="schedule" timezone="UTC" variant="create" />,
    )
    const hidden = (name: string) =>
      container.querySelector<HTMLInputElement>(`input[name="${name}"]`)

    const priority = screen.getByRole("combobox", { name: "Priority" })
    await user.selectOptions(priority, "critical")
    expect(priority).toHaveValue("critical")

    // A new task starts with no set time.
    const day = screen.getByRole("group", { name: "Day" })
    expect(
      within(day).getByRole("button", { name: "Anytime" }),
    ).toHaveAttribute("aria-pressed", "true")
    expect(
      screen.getByText("No set time. It stays on your day until it's done."),
    ).toBeVisible()
    expect(hidden("startAt")).toHaveValue("")
    expect(hidden("dueAt")).toHaveValue("")

    // Tomorrow, then a typed From: To keeps the one-hour length.
    await user.click(within(day).getByRole("button", { name: "Tomorrow" }))
    const tomorrow = new Date(Date.now() + 86_400_000)
      .toISOString()
      .slice(0, 10)
    const start = screen.getByLabelText("Start time · UTC")
    await user.click(start)
    await user.clear(start)
    await user.type(start, "9:15am")
    await user.tab()
    expect(start).toHaveValue("9:15")
    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("10:15")
    expect(hidden("startAt")).toHaveValue(`${tomorrow}T09:15`)
    expect(hidden("dueAt")).toHaveValue(`${tomorrow}T10:15`)
    expect(screen.getByText("1 hr · times in UTC")).toBeVisible()

    // To before From is flagged and holds back the save.
    const due = screen.getByLabelText("Due time · UTC")
    await user.click(due)
    await user.clear(due)
    await user.type(due, "8am")
    await user.tab()
    expect(screen.getByText("To must be after From.")).toBeVisible()
    expect(hidden("scheduleInvalid")).toHaveValue("1")

    // Anytime clears the window again.
    await user.click(within(day).getByRole("button", { name: "Anytime" }))
    expect(hidden("startAt")).toHaveValue("")
    expect(hidden("scheduleInvalid")).toBeNull()
    expect(screen.queryByLabelText("Start time · UTC")).not.toBeInTheDocument()

    // Today picks the next quarter hour, still ahead.
    await user.click(within(day).getByRole("button", { name: "Today" }))
    expect(
      new Date(`${hidden("startAt")!.value}:00Z`).getTime(),
    ).toBeGreaterThan(Date.now())
  })

  it("hides elapsed time choices while allowing any future minute", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <QuestTimePicker
        ariaLabel="Start time · UTC"
        disabled={false}
        id="future-time"
        minTime="12:00"
        onChange={onChange}
        value="12:07"
      />,
    )

    await user.click(screen.getByLabelText("Start time · UTC"))

    expect(
      screen.queryByRole("button", { name: "11:45 AM" }),
    ).not.toBeInTheDocument()
    expect(screen.getByRole("button", { name: "12:00 PM" })).toBeEnabled()

    const exactTime = screen.getByLabelText("Start time · UTC exact value")
    fireEvent.change(exactTime, { target: { value: "11:59" } })
    expect(screen.getByText("Choose 12:00 or later for today.")).toBeVisible()
    expect(screen.getByRole("button", { name: "Use time" })).toBeDisabled()
    fireEvent.change(exactTime, { target: { value: "12:08" } })
    expect(onChange).toHaveBeenCalledWith("12:08")
    expect(screen.getByRole("button", { name: "Use time" })).toBeEnabled()
  })

  it("supports a manual-only time picker bounded by midnight", async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()

    render(
      <QuestTimePicker
        ariaLabel="Restore time · UTC"
        disabled={false}
        id="restore-time"
        maxTime="23:59"
        minTime="21:00"
        onChange={onChange}
        showShortcuts={false}
        value="22:00"
      />,
    )

    await user.click(screen.getByLabelText("Restore time · UTC"))

    expect(screen.queryByLabelText("Time shortcuts")).not.toBeInTheDocument()
    const exactTime = screen.getByLabelText("Restore time · UTC exact value")
    expect(exactTime).toHaveAttribute("max", "23:59")
    expect(exactTime).toHaveAttribute("min", "21:00")
    fireEvent.change(exactTime, { target: { value: "20:59" } })
    expect(onChange).not.toHaveBeenCalled()
    expect(screen.getByRole("button", { name: "Use time" })).toBeDisabled()
    fireEvent.change(exactTime, { target: { value: "22:07" } })
    expect(onChange).toHaveBeenCalledWith("22:07")
    expect(screen.getByRole("button", { name: "Use time" })).toBeEnabled()
  })

  it("waits for an explicit exact-time tap on iPhone", async () => {
    const userAgent = vi
      .spyOn(window.navigator, "userAgent", "get")
      .mockReturnValue(
        "Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile/15E148 Safari/604.1",
      )
    const platform = vi
      .spyOn(window.navigator, "platform", "get")
      .mockReturnValue("iPhone")

    try {
      const user = userEvent.setup()

      render(
        <QuestTimePicker
          ariaLabel="Start time · IST"
          disabled={false}
          id="iphone-time"
          minTime="16:00"
          onChange={vi.fn()}
          value="16:22"
        />,
      )

      await user.click(screen.getByLabelText("Start time · IST"))

      const dialog = screen.getByRole("dialog")
      const exactTime = screen.getByLabelText("Start time · IST exact value")
      await waitFor(() => expect(dialog).toHaveFocus())
      expect(exactTime).not.toHaveFocus()
      expect(exactTime).toHaveAttribute("type", "time")
      expect(
        dialog.querySelector(".quest-time-popover__native-chevron"),
      ).toBeInTheDocument()
      expect(screen.getByRole("button", { name: "4:15 PM" })).toBeEnabled()
    } finally {
      userAgent.mockRestore()
      platform.mockRestore()
    }
  })

  it("keeps the existing Android time-picker focus behavior", async () => {
    const userAgent = vi
      .spyOn(window.navigator, "userAgent", "get")
      .mockReturnValue(
        "Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36",
      )
    const platform = vi
      .spyOn(window.navigator, "platform", "get")
      .mockReturnValue("Linux armv8l")

    try {
      const user = userEvent.setup()

      render(
        <QuestTimePicker
          ariaLabel="Start time · IST"
          disabled={false}
          id="android-time"
          minTime="16:00"
          onChange={vi.fn()}
          value="16:22"
        />,
      )

      await user.click(screen.getByLabelText("Start time · IST"))

      const dialog = screen.getByRole("dialog")
      const exactTime = screen.getByLabelText("Start time · IST exact value")
      await waitFor(() => expect(exactTime).toHaveFocus())
      expect(
        dialog.querySelector(".quest-time-popover__native-chevron"),
      ).not.toBeInTheDocument()
      expect(screen.getByRole("button", { name: "4:15 PM" })).toBeEnabled()
    } finally {
      userAgent.mockRestore()
      platform.mockRestore()
    }
  })

  it("opens the one-month calendar inside the visible app viewport", async () => {
    const user = userEvent.setup()

    render(
      <div id="app-device-viewport">
        <div className="device-main-viewport">
          <QuestDatePicker
            ariaLabel="Start date · UTC"
            id="future-date"
            minDate="2000-01-01"
            onChange={vi.fn()}
            value=""
          />
        </div>
      </div>,
    )

    await user.click(screen.getByLabelText("Start date · UTC"))

    expect(screen.getByText("Select a date")).toBeVisible()
    const currentMonth = new Intl.DateTimeFormat("en-US", {
      month: "long",
      year: "numeric",
    }).format(new Date())
    expect(screen.getByText(currentMonth)).toBeVisible()
    expect(screen.getByRole("button", { name: "Clear date" })).toBeDisabled()
    expect(
      document.querySelector(
        "#app-device-viewport .device-main-viewport > .quest-picker-dialog",
      ),
    ).toBeInTheDocument()
    expect(
      document.querySelector(
        "#app-device-viewport .device-main-viewport > .quest-picker-dialog__overlay",
      ),
    ).toBeInTheDocument()
  })

  it("does not offer another nesting level to a filtered grandchild", () => {
    const root = quest("root")
    const child = quest("child", root.id)
    const grandchild = quest("grandchild", child.id)

    render(
      <QuestList
        emptyDescription="No matches"
        emptyTitle="Empty"
        gates={[]}
        labels={[]}
        mode="active"
        parentOptions={[root, child, grandchild].map(
          ({ id, parentTaskId, title }) => ({ id, parentTaskId, title }),
        )}
        quests={[grandchild]}
      />,
    )

    expect(screen.queryByText("Add Subquest")).not.toBeInTheDocument()
  })

  it("shows unavailable URL filters instead of displaying misleading defaults", () => {
    render(
      <QuestFilterBar
        filters={{
          ...defaultQuestFilters,
          gateId: "00000000-0000-4000-8000-000000000003",
          labelId: "00000000-0000-4000-8000-000000000004",
        }}
        gates={[]}
        isFiltered
        labels={[]}
      />,
    )

    expect(screen.getByLabelText("List")).toHaveValue(
      "00000000-0000-4000-8000-000000000003",
    )
    expect(screen.getByLabelText("Label")).toHaveValue(
      "00000000-0000-4000-8000-000000000004",
    )
    expect(
      screen.getByRole("option", { name: "Unavailable list" }),
    ).toBeVisible()
    expect(
      screen.getByRole("option", { name: "Unavailable Label" }),
    ).toBeVisible()
  })

  it("offers keyboard/touch ordering and sends optimistic versions", async () => {
    questActions.reorderQuestsAction.mockResolvedValue({
      data: {
        quests: [
          { id: "second", version: 2 },
          { id: "first", version: 2 },
        ],
      },
      ok: true,
    })
    const user = userEvent.setup()
    render(
      <QuestList
        emptyDescription="No matches"
        emptyTitle="Empty"
        mode="active"
        quests={[quest("first"), quest("second")]}
        reorderable
      />,
    )

    const handle = screen.getByRole("button", {
      name: "Drag Quest second to reorder",
    })
    const row = screen.getByRole("article", { name: "Quest second" })
    fireEvent.pointerDown(handle, { button: 0, isPrimary: true })
    expect(row).toHaveAttribute("data-lifted")
    fireEvent.pointerCancel(handle)
    expect(row).not.toHaveAttribute("data-lifted")
    expect(questActions.reorderQuestsAction).not.toHaveBeenCalled()

    await user.click(
      screen.getByRole("button", { name: "Move Quest second up" }),
    )
    await waitFor(() =>
      expect(questActions.reorderQuestsAction).toHaveBeenCalledWith({
        quests: [
          { expectedVersion: 1, questId: "second" },
          { expectedVersion: 1, questId: "first" },
        ],
      }),
    )
  })

  it("announces rollback when an optimistic reorder conflicts", async () => {
    questActions.reorderQuestsAction.mockResolvedValue({
      error: { code: "CONFLICT", message: "The Quest changed elsewhere." },
      ok: false,
    })
    const user = userEvent.setup()
    render(
      <QuestList
        emptyDescription="No matches"
        emptyTitle="Empty"
        mode="active"
        quests={[quest("first"), quest("second")]}
        reorderable
      />,
    )

    await user.click(
      screen.getByRole("button", { name: "Move Quest second up" }),
    )
    await waitFor(() =>
      expect(screen.getByRole("status")).toHaveTextContent(
        "The previous order was restored",
      ),
    )
  })
})
