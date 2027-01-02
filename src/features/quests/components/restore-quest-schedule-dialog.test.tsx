import { act, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { toast, Toaster } from "sonner"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  classifyQuestAction,
  rescheduleMissedQuestAction,
  restoreQuestWithScheduleAction,
  softDeleteQuestAction,
} from "@/features/quests/application/actions"
import { RestoreQuestScheduleDialog } from "@/features/quests/components/restore-quest-schedule-dialog"
import { restoreToHomeMotion } from "@/features/today/components/restore-to-home-motion"

vi.mock("@/features/today/components/restore-to-home-motion", () => ({
  restoreToHomeMotion: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ prefetch: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

vi.mock("@/features/quests/application/actions", () => ({
  classifyQuestAction: vi.fn(),
  rescheduleMissedQuestAction: vi.fn(),
  restoreQuestWithScheduleAction: vi.fn(),
  softDeleteQuestAction: vi.fn(),
}))

// 9:56 AM in UTC: the sheet opens on From 10:00 AM → To 11:00 AM.
const referenceNow = "2026-12-06T09:56:00.000Z"

function openSheet() {
  render(
    <RestoreQuestScheduleDialog
      input={{ expectedVersion: 2, questId: "q1" }}
      mode="reschedule"
      onRestored={vi.fn()}
      referenceNow={referenceNow}
      timezone="UTC"
      title="Pay the electricity bill"
    />,
  )
  fireEvent.click(screen.getByRole("button", { name: "Reschedule" }))
}

function type(label: string, text: string) {
  const input = screen.getByLabelText(label)
  fireEvent.focus(input)
  fireEvent.change(input, { target: { value: text } })
  fireEvent.blur(input)
}

describe("Reschedule sheet: day, From, To", () => {
  beforeEach(() => {
    vi.mocked(rescheduleMissedQuestAction).mockReset()
  })

  it("opens on the next free time with a one-hour gap", () => {
    openSheet()

    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    expect(screen.getByLabelText("Start time · UTC")).toHaveValue("10:00")
    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("11:00")
    expect(screen.getByText("1 hr · times in UTC")).toBeVisible()
  })

  it("reads 426 as the next 4:26 still ahead, and To follows", () => {
    openSheet()
    type("Start time · UTC", "426")

    expect(screen.getByLabelText("Start time · UTC")).toHaveValue("4:26")
    expect(screen.getAllByRole("button", { name: "PM" })[0]).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("5:26")
    expect(screen.getByText("1 hr · times in UTC")).toBeVisible()
  })

  it("inserts the colon while a four-digit time is entered", () => {
    openSheet()
    const start = screen.getByLabelText("Start time · UTC")
    fireEvent.focus(start)
    fireEvent.change(start, { target: { value: "1243" } })
    expect(start).toHaveValue("12:43")
    fireEvent.blur(start)
    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("1:43")
  })

  it("says so when To is before From, and waits", () => {
    openSheet()
    type("Start time · UTC", "4:26pm")
    type("Due time · UTC", "3:50pm")

    expect(screen.getByText("To must be after From.")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Reschedule task" }),
    ).toBeDisabled()
  })

  it("uses an exact picked time and keeps the original duration", () => {
    openSheet()
    fireEvent.click(
      screen.getByRole("button", { name: "Choose start time · UTC" }),
    )
    fireEvent.change(
      screen.getByLabelText("Choose start time · UTC exact value"),
      {
        target: { value: "23:47" },
      },
    )
    fireEvent.click(screen.getByRole("button", { name: "Use time" }))

    expect(screen.getByLabelText("Start time · UTC")).toHaveValue("11:47")
    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("12:47")
    expect(
      screen.getByText("1 hr · ends next day · times in UTC"),
    ).toBeVisible()
  })

  it("says so when a time has already passed today", () => {
    openSheet()
    type("Start time · UTC", "8am")

    expect(screen.getByText("Pick a time later than now.")).toBeVisible()
    expect(
      screen.getByRole("button", { name: "Reschedule task" }),
    ).toBeDisabled()
  })

  it("marks an end after midnight as the next day", () => {
    openSheet()
    type("Start time · UTC", "11:40pm")

    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("12:40")
    expect(screen.getByText("next day")).toBeVisible()

    // Typing a morning time after an evening From also lands next day.
    type("Due time · UTC", "12:50am")
    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("12:50")
    expect(screen.getByText("next day")).toBeVisible()
    expect(
      screen.getByText("1 hr 10 min · ends next day · times in UTC"),
    ).toBeVisible()
  })

  it("saves the chosen day and times", async () => {
    vi.mocked(rescheduleMissedQuestAction).mockResolvedValue({
      data: { id: "q1" },
      ok: true,
    } as never)
    openSheet()
    fireEvent.click(screen.getByRole("button", { name: "Tomorrow" }))
    type("Start time · UTC", "9:15am")

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reschedule task" }))
    })

    expect(rescheduleMissedQuestAction).toHaveBeenCalledWith({
      dueAt: "2026-12-07T10:15",
      expectedVersion: 2,
      questId: "q1",
      startAt: "2026-12-07T09:15",
    })
  })

  it("closes when the dimmed area above is tapped", async () => {
    vi.useFakeTimers()
    try {
      openSheet()
      const overlay = document.querySelector(
        "[data-slot='alert-dialog-overlay']",
      )!
      fireEvent.click(overlay)
      await act(async () => {
        vi.advanceTimersByTime(250)
      })
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("closes when pulled down, and settles back from a short pull", async () => {
    vi.useFakeTimers()
    try {
      openSheet()
      const sheet = screen.getByRole("alertdialog")
      const pull = (to: number, at: number) => {
        fireEvent.pointerDown(sheet, {
          button: 0,
          clientY: 100,
          pointerId: 1,
          timeStamp: at,
        })
        fireEvent.pointerMove(sheet, {
          clientY: 100 + to / 2,
          pointerId: 1,
          timeStamp: at + 200,
        })
        fireEvent.pointerMove(sheet, {
          clientY: 100 + to,
          pointerId: 1,
          timeStamp: at + 400,
        })
        fireEvent.pointerUp(sheet, {
          clientY: 100 + to,
          pointerId: 1,
          timeStamp: at + 400,
        })
      }

      pull(40, 0)
      expect(sheet.style.getPropertyValue("--sheet-drag")).toBe("0px")
      expect(screen.getByRole("alertdialog")).toBeInTheDocument()

      pull(160, 1_000)
      await act(async () => {
        vi.advanceTimersByTime(250)
      })
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
    } finally {
      vi.useRealTimers()
    }
  })

  it("closes on the phone's back button instead of leaving the page", async () => {
    const startLength = window.history.length
    openSheet()
    // The sheet adds its history entry a tick after opening.
    await waitFor(() => expect(window.history.length).toBe(startLength + 1))

    await act(async () => {
      window.history.back()
    })
    await waitFor(() =>
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument(),
    )
  })

  it("takes its history entry off again when closed with the close button", async () => {
    const sheetEntry = () =>
      (window.history.state as Record<string, unknown> | null)?.["traketoSheet"]
    openSheet()
    await waitFor(() => expect(sheetEntry()).toBeTruthy())
    const token = sheetEntry()

    fireEvent.click(
      screen.getByRole("button", { name: "Close reschedule editor" }),
    )
    await waitFor(() => expect(sheetEntry()).not.toBe(token))
  })
})

describe("Reschedule sheet: late at night, Anytime, More options", () => {
  beforeEach(() => {
    vi.mocked(rescheduleMissedQuestAction).mockReset()
    vi.mocked(rescheduleMissedQuestAction).mockResolvedValue({
      data: { id: "q1" },
      ok: true,
    } as never)
    vi.mocked(classifyQuestAction).mockReset()
  })

  function openWith(
    props: Partial<Parameters<typeof RestoreQuestScheduleDialog>[0]> = {},
  ) {
    render(
      <RestoreQuestScheduleDialog
        details={{ priority: "medium", taskType: "personal" }}
        input={{ expectedVersion: 2, questId: "q1" }}
        mode="reschedule"
        onRestored={vi.fn()}
        original={{
          dueAt: "2026-12-05T23:15:00.000Z",
          startAt: "2026-12-05T22:15:00.000Z",
        }}
        referenceNow={referenceNow}
        timezone="UTC"
        title="Playing"
        {...props}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Reschedule" }))
  }

  it("suggests tomorrow at the task's own time when the day is nearly over", () => {
    openWith({ referenceNow: "2026-12-06T23:40:00.000Z" })

    expect(screen.getByRole("button", { name: "Tomorrow" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    expect(screen.getByLabelText("Start time · UTC")).toHaveValue("10:15")
    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("11:15")
  })

  it("keeps today earlier in the day", () => {
    openWith()
    expect(screen.getByRole("button", { name: "Today" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
  })

  it("moves the task to Anytime, with no times", async () => {
    openWith()
    fireEvent.click(screen.getByRole("button", { name: "Anytime" }))

    expect(screen.queryByLabelText("Start time · UTC")).toBeNull()
    expect(
      screen.getByText("No set time. It stays on your day until it's done."),
    ).toBeVisible()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reschedule task" }))
    })
    expect(rescheduleMissedQuestAction).toHaveBeenCalledWith({
      dueAt: "",
      expectedVersion: 2,
      questId: "q1",
      startAt: "",
    })
  })

  it("doesn't offer Anytime for a repeating task", () => {
    openWith({ recurring: true })
    expect(screen.queryByRole("button", { name: "Anytime" })).toBeNull()
  })

  it("shows the schedule before the optional priority and type fields", async () => {
    vi.mocked(classifyQuestAction).mockResolvedValue({
      data: { version: 3 },
      ok: true,
    } as never)
    openWith()

    const options = screen.getByText("More options")
    expect(screen.getByRole("alertdialog")).toHaveAttribute("data-step", "2")
    expect(options.closest("details")).not.toHaveAttribute("open")
    fireEvent.click(options)
    expect(options.closest("details")).toHaveAttribute("open")
    fireEvent.change(screen.getByRole("combobox", { name: "Priority" }), {
      target: { value: "high" },
    })

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reschedule task" }))
    })
    expect(classifyQuestAction).toHaveBeenCalledWith({
      expectedVersion: 2,
      priority: "high",
      questId: "q1",
    })
    // The new time lands on the version the change produced.
    expect(rescheduleMissedQuestAction).toHaveBeenCalledWith(
      expect.objectContaining({ expectedVersion: 3, questId: "q1" }),
    )
  })

  it("dismisses the sheet without applying pending changes", async () => {
    openWith()
    expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull()
    fireEvent.click(
      screen.getByRole("button", { name: "Close reschedule editor" }),
    )
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull())
    expect(rescheduleMissedQuestAction).not.toHaveBeenCalled()
  })

  it("leaves priority and type alone when they're not changed", async () => {
    openWith()
    fireEvent.click(screen.getByText("More options"))
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reschedule task" }))
    })
    expect(classifyQuestAction).not.toHaveBeenCalled()
  })
})

describe("Restore from Trash: Anytime today and the task's own length", () => {
  afterEach(() => {
    toast.dismiss()
  })

  beforeEach(() => {
    vi.mocked(restoreToHomeMotion).mockClear()
    vi.mocked(softDeleteQuestAction).mockReset()
    vi.mocked(restoreQuestWithScheduleAction).mockReset()
    vi.mocked(restoreQuestWithScheduleAction).mockResolvedValue({
      data: { id: "q1", version: 5 },
      ok: true,
    })
  })

  function openRestore(at: string) {
    render(
      <RestoreQuestScheduleDialog
        input={{ expectedVersion: 4, questId: "q1" }}
        onRestored={vi.fn()}
        original={{
          dueAt: "2026-12-06T16:00:00.000Z",
          startAt: "2026-12-06T15:30:00.000Z",
        }}
        referenceNow={at}
        timezone="UTC"
        title="Pay the electricity bill"
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Restore Task" }))
  }

  it("keeps the task's own length and says when it was due", () => {
    openRestore("2026-12-06T17:34:00.000Z")

    expect(screen.getByText("Was due 4:00 PM")).toBeVisible()
    expect(screen.getByRole("button", { name: "Pick a time" })).toHaveAttribute(
      "aria-pressed",
      "true",
    )
    expect(screen.getByLabelText("Start time · UTC")).toHaveValue("5:45")
    expect(screen.getByLabelText("Due time · UTC")).toHaveValue("6:15")
  })

  it("does not send the card Home while saving or after a failed restore", async () => {
    const request =
      Promise.withResolvers<
        Awaited<ReturnType<typeof restoreQuestWithScheduleAction>>
      >()
    vi.mocked(restoreQuestWithScheduleAction).mockReturnValueOnce(
      request.promise,
    )
    openRestore("2026-12-06T17:34:00.000Z")
    fireEvent.click(screen.getByRole("button", { name: "Restore to Home" }))
    expect(restoreToHomeMotion).not.toHaveBeenCalled()
    await act(async () => {
      request.resolve({
        ok: false,
        error: { code: "CONFLICT", message: "Task changed." },
      })
    })
    expect(restoreToHomeMotion).not.toHaveBeenCalled()
  })

  it("suggests Anytime today when the day is nearly over, and sends no times", async () => {
    openRestore("2026-12-06T23:46:00.000Z")

    expect(
      screen.getByRole("button", { name: "Anytime today" }),
    ).toHaveAttribute("aria-pressed", "true")
    expect(
      screen.getByText(
        "No set time. Finish it by midnight, or it counts as missed.",
      ),
    ).toBeVisible()

    const button = screen.getByRole("button", { name: "Restore to Home" })
    const origin = new DOMRect(185, 680, 172, 48)
    vi.spyOn(button, "getBoundingClientRect").mockReturnValue(origin)
    await act(async () => {
      fireEvent.click(button)
    })
    expect(restoreToHomeMotion).toHaveBeenCalledExactlyOnceWith(
      "q1",
      origin,
      expect.any(Function),
    )
    expect(restoreQuestWithScheduleAction).toHaveBeenCalledWith({
      dueAt: "",
      expectedVersion: 4,
      questId: "q1",
      startAt: "",
    })
  })

  async function landRestore() {
    render(<Toaster />)
    openRestore("2026-12-06T17:34:00.000Z")
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Restore to Home" }))
    })
    expect(screen.queryByText("Task restored")).toBeNull()
    const onLand = vi.mocked(restoreToHomeMotion).mock.calls[0]![2]
    act(onLand)
    await screen.findByText("Task restored")
    return screen.getByRole("button", { name: "Undo" })
  }

  it("returns the restored version to Trash only once, after landing", async () => {
    const request =
      Promise.withResolvers<Awaited<ReturnType<typeof softDeleteQuestAction>>>()
    vi.mocked(softDeleteQuestAction).mockReturnValueOnce(request.promise)
    const undo = await landRestore()
    fireEvent.click(undo)
    expect(undo).toBeDisabled()
    fireEvent.click(undo)
    expect(softDeleteQuestAction).toHaveBeenCalledExactlyOnceWith({
      questId: "q1",
      expectedVersion: 5,
    })
    expect(screen.queryByText("Back in Trash")).toBeNull()
    await act(async () => {
      request.resolve({ ok: true, data: { id: "q1", version: 6 } })
    })
    expect(await screen.findByText("Back in Trash")).toBeVisible()
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull()
  })

  it("reports a conflicting edit instead of confirming Undo", async () => {
    vi.mocked(softDeleteQuestAction).mockResolvedValueOnce({
      ok: false,
      error: { code: "CONFLICT", message: "The task changed since restore." },
    })
    fireEvent.click(await landRestore())
    expect(
      await screen.findByText("The task changed since restore."),
    ).toBeVisible()
    expect(screen.queryByText("Back in Trash")).toBeNull()
  })

  it("says how little time is left when a time is picked late", () => {
    openRestore("2026-12-06T23:40:00.000Z")
    fireEvent.click(screen.getByRole("button", { name: "Pick a time" }))
    expect(screen.getByText(/Only 19 min left today/u)).toBeVisible()
  })
})
