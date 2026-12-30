import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { TodayFilters } from "@/features/today/components/today-filters"
import type { HomeFilters } from "@/features/today/types"

/** The single toggle swaps the lists for the search field. */
function openTray() {
  fireEvent.click(
    screen.getByRole("button", { name: "Search and filter tasks" }),
  )
}

/** The filter button inside the search field opens the filter card. */
function openFilters() {
  openTray()
  fireEvent.click(screen.getByRole("button", { name: "Filters" }))
}

const noFilters: HomeFilters = {
  customType: null,
  taskType: "any",
  priority: "any",
  labelId: "any",
}

describe("TodayFilters", () => {
  it("keeps search and filters behind one toggle until it is opened", () => {
    render(<TodayFilters activeLabelId="any" filters={noFilters} labels={[]} />)

    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(screen.queryByRole("button", { name: "Filters" })).toBeNull()
    openTray()
    expect(
      screen.getByRole("searchbox", { name: "Search tasks" }),
    ).toBeVisible()
    expect(screen.getByRole("button", { name: "Filters" })).toHaveAttribute(
      "aria-expanded",
      "false",
    )
    expect(screen.queryByRole("button", { name: "All" })).toBeNull()
  })

  it("marks the toggle while a type or priority filter is on", () => {
    render(
      <TodayFilters
        activeLabelId="any"
        filters={{ ...noFilters, taskType: "work" }}
        labels={[]}
      />,
    )

    expect(
      screen.getByRole("button", { name: "Search and filter tasks" }),
    ).toHaveAttribute("data-active", "true")
  })

  it("picks a priority from the filter card", () => {
    const onChange = vi.fn()
    render(
      <TodayFilters
        activeLabelId="any"
        facets={{ priorities: ["high"], types: [] }}
        filters={noFilters}
        labels={[]}
        onChange={onChange}
      />,
    )

    openFilters()
    expect(screen.getByRole("button", { name: "Filters" })).toHaveAttribute(
      "aria-expanded",
      "true",
    )
    fireEvent.click(screen.getByRole("button", { name: "Priority" }))
    const priority = screen.getByRole("group", { name: "Priority" })
    fireEvent.click(within(priority).getByRole("button", { name: "High" }))

    expect(onChange).toHaveBeenCalledWith({ ...noFilters, priority: "high" })
  })

  it("turns a picked choice off when it is tapped again", () => {
    const onChange = vi.fn()
    render(
      <TodayFilters
        activeLabelId="any"
        facets={{
          priorities: ["low"],
          types: [{ customType: null, taskType: "work" }],
        }}
        filters={{ ...noFilters, taskType: "work", priority: "low" }}
        labels={[]}
        onChange={onChange}
      />,
    )

    openFilters()
    fireEvent.click(screen.getByRole("button", { name: "Type, Work" }))
    const type = screen.getByRole("group", { name: "Task type" })
    const work = within(type).getByRole("button", { name: "Work" })
    expect(work).toHaveAttribute("aria-pressed", "true")
    fireEvent.click(work)
    expect(onChange).toHaveBeenLastCalledWith({ ...noFilters, priority: "low" })

    fireEvent.click(screen.getByRole("button", { name: "Priority, Low" }))
    const priority = screen.getByRole("group", { name: "Priority" })
    fireEvent.click(within(priority).getByRole("button", { name: "Low" }))
    expect(onChange).toHaveBeenLastCalledWith({
      ...noFilters,
      taskType: "work",
    })
  })

  it("dismisses the menu with Escape and clears just the selected type", () => {
    const onChange = vi.fn()
    render(
      <TodayFilters
        activeLabelId="any"
        labels={[]}
        filters={{
          ...noFilters,
          search: "read",
          priority: "medium",
          taskType: "personal",
        }}
        facets={{
          priorities: ["medium"],
          types: [{ taskType: "personal", customType: null }],
        }}
        onChange={onChange}
      />,
    )
    fireEvent.click(screen.getByRole("button", { name: "Filters" }))
    const trigger = screen.getByRole("button", { name: "Type, Personal" })
    fireEvent.click(trigger)
    fireEvent.keyDown(screen.getByRole("button", { name: "Personal" }), {
      key: "Escape",
    })
    expect(trigger).toHaveAttribute("aria-expanded", "false")
    expect(onChange).not.toHaveBeenCalled()
    fireEvent.click(
      screen.getByRole("button", { name: "Remove Personal filter" }),
    )
    expect(onChange).toHaveBeenCalledWith({
      ...noFilters,
      search: "read",
      priority: "medium",
    })
    expect(trigger).toHaveFocus()
  })

  it("shows filters that are on as chips you can remove or clear", () => {
    const onChange = vi.fn()
    render(
      <TodayFilters
        activeLabelId="any"
        filters={{ ...noFilters, taskType: "work", priority: "critical" }}
        labels={[]}
        onChange={onChange}
      />,
    )

    const chips = screen.getByRole("group", { name: "Active filters" })
    fireEvent.click(
      within(chips).getByRole("button", { name: "Remove Work filter" }),
    )
    expect(onChange).toHaveBeenLastCalledWith({
      ...noFilters,
      priority: "critical",
    })

    fireEvent.click(
      within(chips).getByRole("button", { name: "Remove Critical filter" }),
    )
    expect(onChange).toHaveBeenLastCalledWith({
      ...noFilters,
      taskType: "work",
    })

    fireEvent.click(within(chips).getByRole("button", { name: "Clear" }))
    expect(onChange).toHaveBeenLastCalledWith(noFilters)
  })

  it("shows only present facets and uses saved custom type names", () => {
    const onChange = vi.fn()
    render(
      <TodayFilters
        activeLabelId="any"
        facets={{
          priorities: ["medium"],
          types: [
            { customType: null, taskType: "personal" },
            { customType: "Gym", taskType: "custom" },
          ],
        }}
        filters={noFilters}
        labels={[]}
        onChange={onChange}
      />,
    )

    openFilters()
    fireEvent.click(screen.getByRole("button", { name: "Type" }))
    const type = screen.getByRole("group", { name: "Task type" })
    expect(within(type).queryByRole("button", { name: "Any" })).toBeNull()
    expect(within(type).getByRole("button", { name: "Personal" })).toBeVisible()
    expect(within(type).getByRole("button", { name: "Gym" })).toBeVisible()
    expect(within(type).queryByRole("button", { name: "Work" })).toBeNull()
    expect(within(type).queryByRole("button", { name: "Custom" })).toBeNull()

    fireEvent.click(within(type).getByRole("button", { name: "Gym" }))
    expect(onChange).toHaveBeenCalledWith({
      ...noFilters,
      customType: "Gym",
      taskType: "custom",
    })

    fireEvent.click(screen.getByRole("button", { name: "Priority" }))
    const priority = screen.getByRole("group", { name: "Priority" })
    expect(
      within(priority).getByRole("button", { name: "Medium" }),
    ).toBeVisible()
    expect(within(priority).queryByRole("button", { name: "High" })).toBeNull()
  })

  it("opens search bar when clicking search trigger and allows immediate typing and instant search", () => {
    const onChange = vi.fn()
    render(
      <TodayFilters
        activeLabelId="any"
        filters={{
          customType: null,
          taskType: "any",
          priority: "any",
          labelId: "any",
        }}
        labels={[]}
        onChange={onChange}
      />,
    )

    const searchTrigger = screen.getByRole("button", {
      name: "Search and filter tasks",
    })
    expect(searchTrigger).toBeVisible()

    // Click to open the tray: search field and filter chips together
    fireEvent.click(searchTrigger)

    expect(screen.getByRole("button", { name: "Filters" })).toBeVisible()
    const searchInput = screen.getByRole("searchbox", { name: "Search tasks" })
    expect(searchInput).toBeVisible()
    const cancelBtn = screen.getByRole("button", { name: "Close search" })
    expect(cancelBtn).toBeVisible()

    // Type query: instant onChange with no lag or debounce delay!
    fireEvent.change(searchInput, { target: { value: "project report" } })
    expect(onChange).toHaveBeenCalledWith({
      customType: null,
      taskType: "any",
      priority: "any",
      labelId: "any",
      search: "project report",
    })

    // The toggle closes the tray and clears the search text
    fireEvent.click(cancelBtn)
    expect(onChange).toHaveBeenCalledWith({
      customType: null,
      taskType: "any",
      priority: "any",
      labelId: "any",
      search: undefined,
    })
    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(
      screen.getByRole("button", { name: "Search and filter tasks" }),
    ).toBeVisible()
  })

  it("supports Enter to apply search immediately and Escape to close", () => {
    const onChange = vi.fn()
    render(
      <TodayFilters
        activeLabelId="any"
        filters={{
          customType: null,
          taskType: "any",
          priority: "any",
          labelId: "any",
        }}
        labels={[]}
        onChange={onChange}
      />,
    )

    openTray()
    const searchInput = screen.getByRole("searchbox", { name: "Search tasks" })

    fireEvent.change(searchInput, { target: { value: "client call" } })
    fireEvent.keyDown(searchInput, { key: "Enter" })

    expect(onChange).toHaveBeenCalledWith({
      customType: null,
      taskType: "any",
      priority: "any",
      labelId: "any",
      search: "client call",
    })

    // Press Escape to cancel
    fireEvent.keyDown(searchInput, { key: "Escape" })
    expect(onChange).toHaveBeenCalledWith({
      customType: null,
      taskType: "any",
      priority: "any",
      labelId: "any",
      search: undefined,
    })
    expect(screen.queryByRole("searchbox")).toBeNull()
  })

  it("preserves continuous typing across multiple keystrokes without cursor/value reset from prop echo", () => {
    let currentFilters: HomeFilters = {
      customType: null,
      taskType: "any",
      priority: "any",
      labelId: "any",
      search: undefined,
    }

    const { rerender } = render(
      <TodayFilters
        activeLabelId="any"
        filters={currentFilters}
        labels={[]}
        onChange={(next) => {
          currentFilters = next
        }}
      />,
    )

    // Open search
    openTray()
    const input = screen.getByRole("searchbox", {
      name: "Search tasks",
    }) as HTMLInputElement

    // 1st keystroke: user types 'c'
    fireEvent.change(input, { target: { value: "c" } })
    expect(input.value).toBe("c")

    // Parent re-renders with currentFilters.search = "c"
    rerender(
      <TodayFilters
        activeLabelId="any"
        filters={currentFilters}
        labels={[]}
        onChange={(next) => {
          currentFilters = next
        }}
      />,
    )
    expect(input.value).toBe("c")

    // 2nd keystroke: user types 'l' -> value is now 'cl'
    fireEvent.change(input, { target: { value: "cl" } })
    expect(input.value).toBe("cl")

    // Parent re-renders with currentFilters.search = "cl"
    rerender(
      <TodayFilters
        activeLabelId="any"
        filters={currentFilters}
        labels={[]}
        onChange={(next) => {
          currentFilters = next
        }}
      />,
    )
    // Must remain "cl" and never get reset or reverted back to "c"!
    expect(input.value).toBe("cl")

    // 3rd keystroke: user types space 'cl '
    fireEvent.change(input, { target: { value: "cl " } })
    expect(input.value).toBe("cl ")

    rerender(
      <TodayFilters
        activeLabelId="any"
        filters={currentFilters}
        labels={[]}
        onChange={(next) => {
          currentFilters = next
        }}
      />,
    )
    expect(input.value).toBe("cl ")

    // 4th keystroke: user types 'i' -> 'cl i'
    fireEvent.change(input, { target: { value: "cl i" } })
    expect(input.value).toBe("cl i")
  })

  it("restores focus and accepts typing on a quick reopen", () => {
    render(<TodayFilters activeLabelId="any" filters={noFilters} labels={[]} />)
    openTray()
    const input = screen.getByRole("searchbox")
    fireEvent.change(input, { target: { value: "old" } })
    fireEvent.keyDown(input, { key: "Escape" })
    expect(screen.queryByRole("searchbox")).toBeNull()
    expect(
      screen.getByRole("button", { name: "Search and filter tasks" }),
    ).toHaveFocus()
    openTray()
    expect(screen.getByRole("searchbox")).toHaveFocus()
    expect(input).toHaveValue("")
    fireEvent.change(input, { target: { value: "new" } })
    expect(input).toHaveValue("new")
  })
})
