import {
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react"
import { ReminderManager } from "./reminder-manager"
import { describe, expect, it, vi } from "vitest"

import {
  NotificationMenu,
  ReminderInboxPanel,
} from "@/features/reminders/components/notification-menu"

const markRead = vi.hoisted(() => vi.fn(async () => ({ ok: true })))
vi.mock("@/features/reminders/application/actions", () => ({
  markNotificationReadAction: markRead,
  createReminderAction: vi.fn(),
  updateReminderAction: vi.fn(),
  cancelReminderAction: vi.fn(),
}))
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}))

vi.mock("next/link", () => ({
  default: ({
    href,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...props} />
  ),
}))

vi.mock("@/features/privacy/client/optional-browser-storage", () => ({
  cookieConsentChangedEvent: "traketo:cookie-consent-changed",
  hasPreferenceStorageConsent: () => false,
  readDeadlineStorageKey: "questly:read-deadline-alerts",
}))

const referenceNow = "2026-09-06T18:00:00.000Z"
const inbox = {
  dueSoonQuests: [
    {
      dueAt: "2026-09-06T18:10:00.000Z",
      id: "quest-one",
      title: "First task",
    },
    {
      dueAt: "2026-09-06T18:20:00.000Z",
      id: "quest-two",
      title: "Second task",
    },
  ],
}

describe("ReminderInboxPanel acknowledgements", () => {
  it("removes one notification when Mark read is clicked without storage consent", () => {
    render(
      <ReminderInboxPanel
        inbox={inbox}
        referenceNow={referenceNow}
        timezone="UTC"
      />,
    )

    const firstAlert = screen.getByRole("article", {
      name: "First task deadline alert",
    })
    fireEvent.click(
      within(firstAlert).getByRole("button", { name: "Mark read" }),
    )

    expect(firstAlert).not.toBeInTheDocument()
    expect(screen.getByText("Second task")).toBeVisible()
    expect(screen.getByText("1 unread alert")).toBeVisible()
  })

  it("removes all notifications when Mark all read is clicked without storage consent", () => {
    render(
      <ReminderInboxPanel
        inbox={inbox}
        referenceNow={referenceNow}
        timezone="UTC"
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }))

    expect(screen.queryByRole("list", { name: "Reminder inbox" })).toBeNull()
    expect(screen.getByText("You're all caught up")).toBeVisible()
    expect(screen.queryByText("No unread alerts")).not.toBeInTheDocument()
  })
})

describe("NotificationMenu popover", () => {
  it("lists each alert as a row that opens that exact task", () => {
    render(
      <NotificationMenu
        inbox={inbox}
        referenceNow={referenceNow}
        timezone="UTC"
      />,
    )

    fireEvent.click(
      screen.getByRole("button", { name: "Open notifications, 2 unread" }),
    )

    const first = screen.getByRole("article", {
      name: "First task deadline alert",
    })
    const link = within(first).getByRole("link", {
      name: "Open task: First task",
    })
    expect(link).toHaveAttribute(
      "href",
      expect.stringContaining("task=quest-one"),
    )
    expect(within(first).getByText("10m")).toBeVisible()
    expect(within(first).getByText("6:10 PM")).toBeVisible()

    fireEvent.click(within(first).getByRole("button", { name: "Mark read" }))
    expect(first).not.toBeInTheDocument()
    expect(screen.getByText("Second task")).toBeVisible()
  })

  it("surfaces untimed scheduled reminders and merges an alert for the same task", async () => {
    const common = { createdAt: referenceNow, readAt: null, dueAt: null }
    render(
      <ReminderInboxPanel
        inbox={{
          dueSoonQuests: inbox.dueSoonQuests,
          notifications: [
            {
              ...common,
              id: "n1",
              questId: "quest-one",
              questTitle: "First task",
            },
            {
              ...common,
              id: "n2",
              questId: "no-date",
              questTitle: "Without deadline",
            },
          ],
        }}
        referenceNow={referenceNow}
        timezone="UTC"
      />,
    )
    expect(screen.getAllByRole("article")).toHaveLength(3)
    expect(screen.getByText("Without deadline")).toBeVisible()
    fireEvent.click(screen.getByRole("button", { name: "Mark all read" }))
    await waitFor(() =>
      expect(markRead).toHaveBeenCalledWith({ notificationId: ["n1", "n2"] }),
    )
  })

  it("keeps the assigned task selected when it is outside the first task page", () => {
    render(
      <ReminderManager
        emailDeliveryEnabled={false}
        timezone="UTC"
        quests={[{ id: "different", title: "Other task" }]}
        reminders={[
          {
            attemptCount: 0,
            id: "reminder",
            questId: "original",
            questTitle: "Original",
            version: 1,
            status: "pending",
            timezone: "UTC",
            channel: "in_app",
            remindAt: referenceNow,
          },
        ]}
      />,
    )
    fireEvent.click(screen.getByText("Edit reminder"))
    expect(screen.getAllByLabelText("Task")[1]).toHaveValue("original")
  })

  it("shows a short explanation when nothing is due soon", () => {
    render(
      <NotificationMenu
        inbox={{ dueSoonQuests: [] }}
        referenceNow={referenceNow}
        timezone="UTC"
      />,
    )

    fireEvent.click(screen.getByRole("button", { name: "Open notifications" }))

    expect(screen.getByText("No alerts right now")).toBeVisible()
    expect(
      screen.queryByRole("button", { name: "Mark all read" }),
    ).not.toBeInTheDocument()
  })
})
