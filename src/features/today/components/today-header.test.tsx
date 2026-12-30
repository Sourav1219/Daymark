import { useState, type AnchorHTMLAttributes } from "react"
import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, describe, expect, it, vi } from "vitest"

import { TodayHeader } from "./today-header"

type MockLinkProps = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href:
    | string
    | Readonly<{
        pathname: string
        query: Readonly<Record<string, string>>
      }>
  onNavigate?: () => void
  prefetch?: boolean
}

vi.mock("next/link", () => ({
  default: ({ href, onNavigate, prefetch, ...props }: MockLinkProps) => {
    const serializedHref =
      typeof href === "string"
        ? href
        : `${href.pathname}?${new URLSearchParams(href.query)}`

    return (
      <a
        {...props}
        data-prefetch={prefetch}
        href={serializedHref}
        onClick={(event) => {
          event.preventDefault()
          onNavigate?.()
        }}
      />
    )
  },
}))

vi.mock("@/features/progression/components/streak-button", () => ({
  StreakButton: () => null,
}))

vi.mock("@/features/reminders/components/notification-menu", () => ({
  NotificationMenu: () => null,
}))

const baseProps = {
  inbox: { dueSoonQuests: [] },
  referenceNow: "2026-09-01T12:00:00.000Z",
  selectedDate: "2026-09-01",
  streak: 0,
  timezone: "UTC",
  todayDate: "2026-09-01",
} as const

describe("TodayHeader", () => {
  it.each([
    ["2026-09-01T23:29:59Z", "night", "morning"],
    ["2026-09-01T06:29:59Z", "morning", "afternoon"],
    ["2026-09-01T11:29:59Z", "afternoon", "evening"],
    ["2026-09-01T18:29:59Z", "evening", "night"],
  ])(
    "updates the tint at the local boundary after %s",
    (time, before, after) => {
      vi.useFakeTimers()
      try {
        vi.setSystemTime(new Date(time))
        const { container } = render(
          <TodayHeader
            {...baseProps}
            referenceNow={time}
            timezone="Asia/Kolkata"
          />,
        )
        const header = container.querySelector(".today-topbar")
        expect(header).toHaveAttribute("data-daypart", before)
        act(() => {
          vi.advanceTimersByTime(1000)
        })
        expect(header).toHaveAttribute("data-daypart", after)
      } finally {
        vi.useRealTimers()
      }
    },
  )
  it("updates the visible calendar immediately, without pre-loading days Home shows itself", async () => {
    const user = userEvent.setup()
    function ControlledHeader() {
      const [selectedDate, setSelectedDate] = useState<string>(
        baseProps.selectedDate,
      )
      return (
        <TodayHeader
          {...baseProps}
          onDateNavigate={setSelectedDate}
          selectedDate={selectedDate}
        />
      )
    }

    render(<ControlledHeader />)

    const previous = screen.getByRole("link", { name: "Previous day" })
    // Home picks days in place, so each day isn't fetched ahead of time.
    expect(previous).toHaveAttribute("data-prefetch", "false")

    await user.click(previous)

    expect(screen.getByRole("link", { current: "date" })).toHaveTextContent(
      "31",
    )
  })

  it("shows the selected date above the greeting", () => {
    render(<TodayHeader {...baseProps} userName="Sourav Verma" />)

    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Good afternoon, Sourav",
    )
    const when = screen.getByText("Today").closest("time")
    expect(when).toHaveAttribute("datetime", "2026-09-01")
    expect(when).toHaveTextContent("Today · Tue, 1 Sep")
    // Already on today: no way back to offer.
    expect(screen.queryByRole("link", { name: "Today" })).toBeNull()
  })

  it("notices the hour after midnight", () => {
    render(
      <TodayHeader
        {...baseProps}
        referenceNow="2026-09-01T00:09:00.000Z"
        userName="Sourav Verma"
      />,
    )
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Still up, Sourav?",
    )
  })

  it("names another day and offers the way back in the same line", () => {
    render(<TodayHeader {...baseProps} selectedDate="2026-09-02" />)

    expect(screen.getByText("Tomorrow").closest("time")).toHaveAttribute(
      "datetime",
      "2026-09-02",
    )
    expect(screen.getByRole("link", { name: "Today" })).toHaveAttribute(
      "href",
      "/today?date=2026-09-01",
    )
  })
})

describe("TodayHeader upcoming days", () => {
  it("opens the days ahead in the week strip and the next-day arrow", () => {
    render(<TodayHeader {...baseProps} />)

    // 1 September 2026 is a Tuesday: Wednesday to Saturday are ahead.
    const week = screen.getByRole("navigation", {
      name: "Choose activity date",
    })
    const saturday = within(week)
      .getAllByRole("link")
      .find((link) => link.textContent?.includes("5"))
    expect(saturday).toBeDefined()
    expect(screen.getByRole("link", { name: "Next day" })).toBeInTheDocument()
  })
})

describe("TodayHeader greeting with long names", () => {
  function measured(fullWidth: number) {
    // The heading has 280px of room; the hidden copy of the full greeting
    // is fullWidth wide at full size.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.tagName === "H1" ? 280 : 0
      },
    )
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockImplementation(
      function (this: HTMLElement) {
        return this.classList.contains("today-topbar__title-measure")
          ? fullWidth
          : 0
      },
    )
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("keeps the full greeting when it fits", () => {
    measured(250)
    render(<TodayHeader {...baseProps} userName="Sourav Verma" />)

    const heading = screen.getByRole("heading", { level: 1 })
    expect(heading).toHaveTextContent("Good afternoon, Sourav")
    expect(heading).toHaveAttribute("data-fit", "full")
  })

  it("shrinks a little when that is enough", () => {
    measured(310)
    render(<TodayHeader {...baseProps} userName="Christopher" />)

    const heading = screen.getByRole("heading", { level: 1 })
    expect(heading).toHaveTextContent("Good afternoon, Christopher")
    expect(heading).toHaveAttribute("data-fit", "small")
  })

  it("says Hi instead, at full size, when the name is too long", () => {
    measured(400)
    render(<TodayHeader {...baseProps} userName="Venkatalakshmi Iyer" />)

    const heading = screen.getByRole("heading", { level: 1 })
    expect(heading).toHaveTextContent(/^Hi, Venkatalakshmi$/u)
    expect(heading).toHaveAttribute("data-fit", "hi")
  })
})

describe("TodayHeader week marks", () => {
  it("dots days with tasks, orange where one was missed, and leaves today unmarked", () => {
    render(
      <TodayHeader
        {...baseProps}
        weekMarks={{ "2026-08-31": "missed", "2026-09-03": "tasks" }}
      />,
    )
    const week = screen.getByRole("navigation", {
      name: "Choose activity date",
    })
    const monday = within(week).getByRole("link", { name: /Mon\s*31/u })
    const thursday = within(week).getByRole("link", { name: /Thu\s*3/u })
    const today = within(week).getByRole("link", { name: /Tue\s*1/u })
    expect(monday).toHaveAttribute("data-mark", "missed")
    expect(monday).toHaveTextContent("missed tasks")
    expect(thursday).toHaveAttribute("data-mark", "tasks")
    expect(today).not.toHaveAttribute("data-mark")
  })
})
