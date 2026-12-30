import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { useState } from "react"
import { describe, expect, it, vi } from "vitest"

import { NewTaskSheet } from "./new-task-sheet"
import { addDaysToLocalDate } from "@/features/reminders/domain/timezone"

const queueCreate = vi.hoisted(() => vi.fn())

vi.mock("next/navigation", () => ({
  usePathname: () => "/today",
  useRouter: () => ({ prefetch: vi.fn(), refresh: vi.fn(), replace: vi.fn() }),
}))

vi.mock("@/features/quests/application/actions", () => ({
  createQuestAction: vi.fn(async () => null),
}))

vi.mock("@/features/offline/components/offline-provider", () => ({
  useOffline: () => ({ queueCreate }),
}))

/** The sheet with an opener, as the bottom bar's + gives it. */
function Sheet() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button onClick={() => setOpen(true)} type="button">
        New task
      </button>
      <NewTaskSheet onOpenChange={setOpen} open={open} timezone="UTC" />
    </>
  )
}

function openSheet() {
  render(<Sheet />)
  fireEvent.click(screen.getByRole("button", { name: "New task" }))
  return screen.getByRole("dialog", { name: "New task" })
}

describe("NewTaskSheet, step by step", () => {
  it("tracks the keyboard and viewport pan while the sheet is open", async () => {
    const viewport = Object.assign(new EventTarget(), {
      height: 844,
      offsetTop: 0,
    })
    vi.stubGlobal("visualViewport", viewport)
    const frame = document.createElement("div")
    frame.id = "app-device-viewport"
    document.body.append(frame)
    frame.getBoundingClientRect = () => new DOMRect(0, 0, 390, 844)
    try {
      const sheet = openSheet()
      const inset = () => sheet.style.getPropertyValue("--sheet-covered")
      expect(inset()).toBe("0px")
      viewport.height = 460
      viewport.dispatchEvent(new Event("resize"))
      await waitFor(() => expect(inset()).toBe("384px"))
      viewport.offsetTop = 80
      viewport.dispatchEvent(new Event("scroll"))
      await waitFor(() => expect(inset()).toBe("304px"))
      expect(sheet.style.getPropertyValue("--sheet-top")).toBe("80px")
      viewport.height = 844
      viewport.offsetTop = 0
      viewport.dispatchEvent(new Event("resize"))
      await waitFor(() => expect(inset()).toBe("0px"))
      expect(sheet.style.getPropertyValue("--sheet-top")).toBe("0px")
      fireEvent.click(within(sheet).getByRole("button", { name: "Close" }))
      await waitFor(() => expect(sheet).not.toBeInTheDocument())
    } finally {
      vi.unstubAllGlobals()
      frame.remove()
    }
  })

  it("starts on the title and keeps the future Home day for quick saves and When", async () => {
    const date = addDaysToLocalDate(new Date().toISOString().slice(0, 10), 1)
    render(
      <NewTaskSheet
        initialDate={date}
        onOpenChange={() => {}}
        open
        timezone="UTC"
      />,
    )

    const sheet = screen.getByRole("dialog", { name: "New task" })
    expect(sheet).toHaveAttribute("data-step", "1")
    fireEvent.input(within(sheet).getByLabelText("Task title"), {
      target: { value: "Read a chapter" },
    })
    const form = new FormData(sheet.querySelector("form")!)
    expect(form.get("startAt")).toBe(`${date}T09:00`)
    expect(form.get("dueAt")).toBe(`${date}T10:00`)

    await waitFor(() => expect(sheet).toHaveAttribute("data-step", "2"))
    expect(
      within(sheet).getByRole("button", { name: /^Tomorrow$/u }),
    ).toHaveAttribute("aria-pressed", "true")
  })

  it("opens on the title alone, focused, with Create waiting for it", async () => {
    const sheet = openSheet()

    expect(sheet).toHaveAttribute("data-step", "1")
    await waitFor(() =>
      expect(screen.getByLabelText("Task title")).toHaveFocus(),
    )
    expect(screen.getByRole("button", { name: "Create Task" })).toBeDisabled()
  })

  it("closes after saving a task to the offline queue", async () => {
    const network = vi.spyOn(navigator, "onLine", "get").mockReturnValue(false)
    queueCreate.mockResolvedValueOnce({ title: "Offline draft" })
    try {
      const user = userEvent.setup()
      const sheet = openSheet()
      await user.type(
        within(sheet).getByLabelText("Task title"),
        "Offline draft",
      )
      await user.click(
        within(sheet).getByRole("button", { name: "Create Task" }),
      )

      expect(queueCreate).toHaveBeenCalledOnce()
      await waitFor(() => expect(sheet).not.toBeInTheDocument())
    } finally {
      network.mockRestore()
    }
  })

  it("brings When once a title is typed, then the rest once When is chosen", async () => {
    const user = userEvent.setup()
    const sheet = openSheet()

    await user.type(screen.getByLabelText("Task title"), "Send the report")
    expect(screen.getByRole("button", { name: "Create Task" })).toBeEnabled()
    // When follows once typing pauses.
    await waitFor(() => expect(sheet).toHaveAttribute("data-step", "2"))

    const day = within(sheet).getByRole("group", { name: "Day" })
    await user.click(within(day).getByRole("button", { name: "Tomorrow" }))
    expect(sheet).toHaveAttribute("data-step", "3")
    // Nothing typed is lost along the way.
    expect(screen.getByLabelText("Task title")).toHaveValue("Send the report")
    expect(
      screen.getByRole("combobox", { name: "Priority" }),
    ).toBeInTheDocument()
  })

  it("shows every step at once when the top strip is pulled up", () => {
    const sheet = openSheet()
    const head = sheet.querySelector<HTMLElement>(".today-sheet__head")!

    act(() => {
      fireEvent.pointerDown(head, { button: 0, clientY: 300, pointerId: 1 })
      fireEvent.pointerMove(sheet, { clientY: 290, pointerId: 1 })
      fireEvent.pointerMove(sheet, { clientY: 260, pointerId: 1 })
      fireEvent.pointerUp(sheet, { clientY: 260, pointerId: 1 })
    })

    expect(sheet).toHaveAttribute("data-step", "3")
  })

  it("starts from the first step again each time it opens", async () => {
    const user = userEvent.setup()
    const sheet = openSheet()
    await user.type(screen.getByLabelText("Task title"), "Gym")
    await waitFor(() => expect(sheet).toHaveAttribute("data-step", "2"))

    await user.click(screen.getByRole("button", { name: "Close" }))
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    )
    fireEvent.click(screen.getByRole("button", { name: "New task" }))
    expect(screen.getByRole("dialog", { name: "New task" })).toHaveAttribute(
      "data-step",
      "1",
    )
  })
})
