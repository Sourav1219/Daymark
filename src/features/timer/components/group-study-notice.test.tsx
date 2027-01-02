import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { GroupStudyNotice } from "./group-study-notice"

describe("GroupStudyNotice", () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it("renders created, privacy, left, and ended compact pills", () => {
    const onDismiss = vi.fn()
    const { rerender } = render(
      <GroupStudyNotice
        notice={{ joinCode: "K7M4QX2P", kind: "created", roomName: "Focus" }}
        onDismiss={onDismiss}
      />,
    )
    expect(screen.getByRole("status")).toHaveTextContent(
      "Room created. Code K7M4QX2P.",
    )
    expect(screen.getByText("K7M4QX2P")).toBeInTheDocument()

    rerender(
      <GroupStudyNotice
        notice={{ kind: "privacy-on" }}
        onDismiss={onDismiss}
      />,
    )
    expect(screen.getByRole("status")).toHaveTextContent("Privacy mode on")
    expect(screen.getByText("Hidden")).toBeInTheDocument()

    rerender(
      <GroupStudyNotice
        notice={{ kind: "privacy-off" }}
        onDismiss={onDismiss}
      />,
    )
    expect(screen.getByRole("status")).toHaveTextContent("Privacy mode off")
    expect(screen.getByText("Visible")).toBeInTheDocument()

    rerender(
      <GroupStudyNotice
        notice={{ kind: "left", savedLabel: "43m" }}
        onDismiss={onDismiss}
      />,
    )
    expect(screen.getByRole("status")).toHaveTextContent("43m saved to today")

    rerender(
      <GroupStudyNotice
        notice={{ kind: "ended", participantCount: 2, savedLabel: "43m" }}
        onDismiss={onDismiss}
      />,
    )
    expect(screen.getByRole("status")).toHaveTextContent(
      "Room ended for everyone. 43m saved to today.",
    )
  })

  it("auto-dismisses and supports manual dismiss", async () => {
    const onDismiss = vi.fn()
    render(
      <GroupStudyNotice
        notice={{ kind: "privacy-on" }}
        onDismiss={onDismiss}
      />,
    )

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2_800)
    })
    expect(onDismiss).toHaveBeenCalledTimes(1)

    screen.getByRole("button", { name: "Dismiss" }).click()
    expect(onDismiss).toHaveBeenCalledTimes(2)
  })
})
