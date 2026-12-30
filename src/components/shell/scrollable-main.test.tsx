import { fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ScrollableMain } from "@/components/shell/scrollable-main"

const navigation = vi.hoisted(() => ({ bfcacheId: "profile-entry" }))

vi.mock("next/navigation", () => ({
  useRouter: () => navigation,
}))

describe("ScrollableMain", () => {
  beforeEach(() => {
    navigation.bfcacheId = `entry-${crypto.randomUUID()}`
  })

  it("restores its scroll position for a browser history entry", () => {
    const historyEntry = navigation.bfcacheId
    const firstRender = render(<ScrollableMain>Profile</ScrollableMain>)
    const main = screen.getByRole("main")

    main.scrollTop = 640
    fireEvent.scroll(main)
    firstRender.unmount()

    navigation.bfcacheId = historyEntry
    render(<ScrollableMain>Profile</ScrollableMain>)

    expect(screen.getByRole("main")).toHaveProperty("scrollTop", 640)
  })

  it("starts at the top for a fresh navigation entry", () => {
    const firstRender = render(<ScrollableMain>Profile</ScrollableMain>)
    const main = screen.getByRole("main")

    main.scrollTop = 480
    fireEvent.scroll(main)
    firstRender.unmount()

    navigation.bfcacheId = `fresh-${crypto.randomUUID()}`
    render(<ScrollableMain>Profile</ScrollableMain>)

    expect(screen.getByRole("main")).toHaveProperty("scrollTop", 0)
  })

  it("goes back to the top when the same frame moves to a new page", () => {
    // In the app the frame stays mounted across pages; only the history
    // entry changes. The new page must not inherit the old scroll.
    const view = render(<ScrollableMain>Home</ScrollableMain>)
    const main = screen.getByRole("main")
    main.scrollTop = 520
    fireEvent.scroll(main)

    navigation.bfcacheId = `next-${crypto.randomUUID()}`
    view.rerender(<ScrollableMain>Timer</ScrollableMain>)

    expect(screen.getByRole("main")).toHaveProperty("scrollTop", 0)
  })
})
