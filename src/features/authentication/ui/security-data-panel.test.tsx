import { act, render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { ACTIVE_SESSIONS_CHANGED_EVENT } from "@/features/authentication/client/session-events"

import { ProfileDataExperience } from "./profile-data-experience"
import {
  DeleteAccountCard,
  SessionsCard,
  SecurityDataPanel,
} from "./security-data-panel"

const mocks = vi.hoisted(() => ({
  clearPrivateOfflineData: vi.fn(async () => undefined),
  disablePushNotifications: vi.fn(async () => true),
  enablePushNotifications: vi.fn(async () => true),
  getActivePushSubscription: vi.fn(
    async (): Promise<PushSubscription | null> => null,
  ),
  getOfflineStorageStatus: vi.fn(async () => ({
    enabled: true,
    locked: false,
  })),
  listActiveSessionsAction: vi.fn(),
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  supportsPushNotifications: vi.fn(() => true),
  updateEmailRemindersAction: vi.fn(
    async (input: { enabled: boolean; expectedVersion: number }) => ({
      data: {
        changedAt: "2026-08-24T09:18:00.000Z",
        enabled: input.enabled,
        version: input.expectedVersion + 1,
      },
      ok: true as const,
    }),
  ),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: mocks.push,
    refresh: mocks.refresh,
    replace: mocks.replace,
  }),
}))

vi.mock(
  "@/features/authentication/application/account-security-actions",
  () => ({
    deleteAccountAction: vi.fn(async () => ({
      ok: true,
      data: { deleted: true },
    })),
    exportAccountDataAction: vi.fn(async () => null),
    listActiveSessionsAction: mocks.listActiveSessionsAction,
    revokeSessionAction: vi.fn(async () => ({
      data: { revoked: true },
      ok: true,
    })),
    resetAccountDataAction: vi.fn(async () => null),
    signOutEverywhereAction: vi.fn(async () => ({
      data: { signedOut: true },
      ok: true,
    })),
  }),
)

vi.mock("@/features/offline/storage/offline-database", () => ({
  clearPrivateOfflineData: mocks.clearPrivateOfflineData,
  getOfflineStorageStatus: mocks.getOfflineStorageStatus,
  offlinePasscodeMinLength: 8,
  offlineStorageChangedEvent: "storage-changed",
}))

vi.mock("@/features/reminders/application/actions", () => ({
  updateEmailRemindersAction: mocks.updateEmailRemindersAction,
}))

const emailConsent = {
  changedAt: null,
  enabled: true,
  version: 1,
} as const

vi.mock("@/features/reminders/components/automatic-push-enrollment", () => ({
  disablePushNotifications: mocks.disablePushNotifications,
  enablePushNotifications: mocks.enablePushNotifications,
  getActivePushSubscription: mocks.getActivePushSubscription,
  supportsPushNotifications: mocks.supportsPushNotifications,
}))

const macSession = {
  createdAt: "2026-08-27T18:00:00.000Z",
  expiresAt: "2026-09-03T18:00:00.000Z",
  id: "mac-session",
  ipAddress: null,
  userAgent:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36",
} as const

const phoneSession = {
  createdAt: "2026-08-27T18:30:00.000Z",
  expiresAt: "2026-09-03T18:30:00.000Z",
  id: "phone-session",
  ipAddress: null,
  userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Safari/605.1.15",
} as const

describe("SecurityDataPanel sessions", () => {
  const requestPermission = vi.fn(
    async () => "granted" as NotificationPermission,
  )

  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockClear())
    mocks.getActivePushSubscription.mockResolvedValue(null)
    mocks.supportsPushNotifications.mockReturnValue(true)
    requestPermission.mockClear()
    vi.stubGlobal("Notification", {
      permission: "default",
      requestPermission,
    })
  })

  afterEach(() => vi.unstubAllGlobals())

  it("keeps each Profile data action in one row and preserves the confirmation steps", async () => {
    const user = userEvent.setup()
    render(
      <ProfileDataExperience emailReminderConsent={emailConsent} hasPassword />,
    )
    expect(screen.queryByText(/Web push notifications/i)).toBeNull()
    expect(
      screen.getByRole("checkbox", { name: "Email reminders" }),
    ).toBeChecked()
    await user.click(screen.getByRole("button", { name: /Offline storage/ }))
    expect(await screen.findByLabelText("Offline passcode")).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: /Download my data/ }))
    expect(
      await screen.findByRole("dialog", { name: "Export your data" }),
    ).toBeInTheDocument()
    await user.keyboard("{Escape}")
    await user.click(
      screen.getByRole("button", { name: /Reset tasks & progress/ }),
    )
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus()
    expect(screen.getByLabelText(/type reset to confirm/i)).toBeRequired()
    await user.keyboard("{Escape}")
    await user.click(screen.getByRole("button", { name: /Delete account/ }))
    expect(screen.getByLabelText("Password")).toBeRequired()
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
  })
  it("shows the current device first, updates the count and confirms global sign-out", async () => {
    const user = userEvent.setup()
    mocks.listActiveSessionsAction.mockResolvedValue({
      ok: true,
      data: [phoneSession, macSession],
    })
    render(
      <SessionsCard
        inProfileSheet
        currentSessionId={macSession.id}
        initialSessions={[macSession]}
      />,
    )
    expect(screen.getByText("1 active session")).toBeInTheDocument()
    expect(screen.queryByRole("button", { name: "Sign out" })).toBeNull()
    act(() => window.dispatchEvent(new Event(ACTIVE_SESSIONS_CHANGED_EVENT)))
    expect(await screen.findByText("2 active sessions")).toBeInTheDocument()
    expect(screen.getAllByRole("listitem")[0]).toHaveTextContent(
      "Chrome on macOS",
    )
    expect(screen.getByRole("button", { name: "Sign out" })).toBeEnabled()
    await user.click(
      screen.getByRole("button", { name: "Sign out of all devices" }),
    )
    expect(screen.getByRole("alertdialog")).toHaveTextContent(
      "including this one",
    )
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("alertdialog")).toBeNull()
  })
  it("updates the device list when another device changes the account sessions", async () => {
    mocks.listActiveSessionsAction.mockResolvedValue({
      data: [macSession, phoneSession],
      ok: true,
    })
    render(
      <SecurityDataPanel
        currentSessionId={macSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[macSession]}
      />,
    )

    expect(screen.getByText("Chrome on macOS")).toBeInTheDocument()
    expect(screen.queryByText("Safari on iPhone")).not.toBeInTheDocument()

    act(() => window.dispatchEvent(new Event(ACTIVE_SESSIONS_CHANGED_EVENT)))

    await waitFor(() => {
      expect(screen.getByText("Safari on iPhone")).toBeInTheDocument()
    })
    expect(mocks.listActiveSessionsAction).toHaveBeenCalledOnce()
  })

  it("keeps loopback sessions visible without displaying their network addresses", () => {
    const localhostSession1 = {
      createdAt: "2026-08-27T19:00:00.000Z",
      expiresAt: "2026-09-03T19:00:00.000Z",
      id: "local-session-1",
      ipAddress: "127.0.0.1",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36",
    }
    const localhostSession2 = {
      createdAt: "2026-08-27T19:30:00.000Z",
      expiresAt: "2026-09-03T19:30:00.000Z",
      id: "local-session-2",
      ipAddress: "0000:0000:0000:0000:0000:0000:0000:0000",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36",
    }
    const realSession = {
      createdAt: "2026-08-27T20:00:00.000Z",
      expiresAt: "2026-09-03T20:00:00.000Z",
      id: "real-session",
      ipAddress: "128.185.168.217",
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0 Safari/537.36",
    }

    render(
      <SecurityDataPanel
        currentSessionId={realSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[localhostSession1, localhostSession2, realSession]}
      />,
    )

    const sessionsHeading = screen.getByRole("heading", {
      name: "Active sessions",
    })
    expect(
      sessionsHeading.parentElement?.querySelector("span"),
    ).toHaveTextContent("3")

    expect(screen.getAllByText("Chrome on macOS")).toHaveLength(3)
    expect(screen.getByText("128.185.168.217")).toBeInTheDocument()

    expect(screen.queryByText("127.0.0.1")).not.toBeInTheDocument()
    expect(
      screen.queryByText("0000:0000:0000:0000:0000:0000:0000:0000"),
    ).not.toBeInTheDocument()
  })

  it("does not render export or delete account buttons on the Active Sessions tab", () => {
    render(
      <SecurityDataPanel
        currentSessionId={macSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[macSession]}
      />,
    )

    expect(
      screen.getByRole("tab", { name: /active sessions/i }),
    ).toHaveAttribute("aria-selected", "true")
    expect(
      screen.queryByRole("heading", { name: "Export your data" }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("heading", { name: "Delete account" }),
    ).not.toBeInTheDocument()
  })

  it("switches to Consent & Data tab and renders consent controls and data actions", async () => {
    render(
      <SecurityDataPanel
        currentSessionId={macSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[macSession]}
      />,
    )

    const consentTab = screen.getByRole("tab", { name: /consent & data/i })
    act(() => {
      consentTab.click()
    })

    expect(consentTab).toHaveAttribute("aria-selected", "true")

    // Consent Controls
    expect(
      screen.getByRole("heading", { name: "Consent Controls" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { level: 4, name: "Email Task Reminders" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { level: 4, name: "Web Push Notifications" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", {
        level: 4,
        name: "Encrypted Local Device Storage",
      }),
    ).toBeInTheDocument()

    // Real consent state: email default since sign-up, offline from this
    // device, push unavailable without a deployment key.
    expect(
      screen.getByText("On since you created your account"),
    ).toBeInTheDocument()
    expect(
      await screen.findByText("Encrypted on this device"),
    ).toBeInTheDocument()
    expect(
      screen.getByText("Not available in this deployment"),
    ).toBeInTheDocument()

    // Cookies should NOT be here (they are separate)
    expect(screen.queryByText(/cookie preferences/i)).not.toBeInTheDocument()
    expect(
      screen.queryByText(/optional preferences storage/i),
    ).not.toBeInTheDocument()

    // Consent Ledger belongs on Privacy Centre, not in profile settings
    expect(
      screen.queryByRole("heading", { name: "Consent Ledger" }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("LEDGER-001")).not.toBeInTheDocument()

    // Export, reset & delete account
    expect(
      screen.getByRole("heading", { name: "Export your data" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: /request export/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: "Reset tasks & progress" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: /reset my data/i }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { name: "Delete account" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: /delete my account/i }),
    ).toBeInTheDocument()
  })

  it("requires an explicit confirmation before resetting account data", async () => {
    const user = userEvent.setup()
    render(
      <SecurityDataPanel
        currentSessionId={macSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[macSession]}
      />,
    )

    await user.click(screen.getByRole("tab", { name: /consent & data/i }))
    await user.click(screen.getByRole("button", { name: /reset my data/i }))

    expect(
      screen.getByRole("dialog", { name: "Reset tasks and progress?" }),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus()
    expect(screen.getByLabelText(/type reset to confirm/i)).toBeRequired()
    expect(
      screen.getByRole("button", { name: "Reset tasks & progress" }),
    ).toBeInTheDocument()
  })

  it("persists the email reminder choice and shows when it changed", async () => {
    const user = userEvent.setup()
    render(
      <SecurityDataPanel
        currentSessionId={macSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[macSession]}
        pushPublicKey="test-public-key"
      />,
    )
    await user.click(screen.getByRole("tab", { name: /consent & data/i }))

    const email = screen.getByRole("checkbox", {
      name: "Toggle email reminders",
    })
    await user.click(email)
    await waitFor(() => expect(email).not.toBeChecked())
    expect(mocks.updateEmailRemindersAction).toHaveBeenLastCalledWith({
      enabled: false,
      expectedVersion: 1,
    })
    expect(
      screen.getByRole("status", { name: "Email reminders Withdrawn" }),
    ).toBeInTheDocument()
    expect(screen.getByText(/Consent withdrawn: Aug 24, 2026/)).toBeVisible()
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()

    await user.click(email)
    await waitFor(() => expect(email).toBeChecked())
    expect(mocks.updateEmailRemindersAction).toHaveBeenLastCalledWith({
      enabled: true,
      expectedVersion: 2,
    })
    expect(
      screen.getByRole("status", { name: "Email reminders Enabled" }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(
      screen.queryByRole("status", { name: "Email reminders Enabled" }),
    ).not.toBeInTheDocument()
  })

  it("keeps the email switch unchanged when saving fails", async () => {
    const user = userEvent.setup()
    mocks.updateEmailRemindersAction.mockResolvedValueOnce({
      error: { code: "CONFLICT", message: "Settings changed elsewhere." },
      ok: false,
    } as never)
    render(
      <SecurityDataPanel
        currentSessionId={macSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[macSession]}
      />,
    )
    await user.click(screen.getByRole("tab", { name: /consent & data/i }))

    const email = screen.getByRole("checkbox", {
      name: "Toggle email reminders",
    })
    await user.click(email)

    await waitFor(() =>
      expect(mocks.updateEmailRemindersAction).toHaveBeenCalled(),
    )
    expect(email).toBeChecked()
    expect(
      screen.queryByRole("status", { name: "Email reminders Withdrawn" }),
    ).not.toBeInTheDocument()
  })

  it("updates push and device storage switches with status feedback", async () => {
    const user = userEvent.setup()
    render(
      <SecurityDataPanel
        currentSessionId={macSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[macSession]}
        pushPublicKey="test-public-key"
      />,
    )
    await user.click(screen.getByRole("tab", { name: /consent & data/i }))

    const push = screen.getByRole("checkbox", {
      name: "Toggle web push notifications",
    })
    await user.click(push)
    await waitFor(() => expect(push).toBeChecked())
    expect(requestPermission).toHaveBeenCalledOnce()
    expect(mocks.enablePushNotifications).toHaveBeenCalledWith(
      "test-public-key",
    )
    expect(
      screen.getByRole("status", { name: "Web push Enabled" }),
    ).toBeInTheDocument()
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()

    await user.click(push)
    await waitFor(() => expect(push).not.toBeChecked())
    expect(mocks.disablePushNotifications).toHaveBeenCalledOnce()
    expect(
      screen.getByRole("status", { name: "Web push Withdrawn" }),
    ).toBeInTheDocument()

    const offline = screen.getByRole("checkbox", {
      name: "Toggle Encrypted Local Device Storage",
    })
    await waitFor(() => expect(offline).toBeChecked())
    await user.click(offline)
    await waitFor(() => expect(offline).not.toBeChecked())
    expect(mocks.clearPrivateOfflineData).toHaveBeenCalledOnce()
    expect(
      screen.getByRole("status", { name: "Device storage Withdrawn" }),
    ).toBeInTheDocument()
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()

    mocks.getOfflineStorageStatus.mockResolvedValueOnce({
      enabled: false,
      locked: false,
    })
    await user.click(offline)
    expect(
      await screen.findByLabelText("Create offline passcode"),
    ).toBeInTheDocument()
    expect(offline).not.toBeChecked()
  })

  it("shows withdrawn directly when browser permission is declined", async () => {
    const user = userEvent.setup()
    requestPermission.mockResolvedValueOnce("denied")
    render(
      <SecurityDataPanel
        currentSessionId={macSession.id}
        emailReminderConsent={emailConsent}
        initialSessions={[macSession]}
        pushPublicKey="test-public-key"
      />,
    )
    await user.click(screen.getByRole("tab", { name: /consent & data/i }))

    const push = screen.getByRole("checkbox", {
      name: "Toggle web push notifications",
    })
    await user.click(push)
    await waitFor(() => expect(push).not.toBeChecked())
    expect(mocks.enablePushNotifications).not.toHaveBeenCalled()
    expect(
      screen.getByRole("status", { name: "Web push Withdrawn" }),
    ).toBeInTheDocument()
  })

  it("clears offline data and navigates to /sign-out?reason=deleted on successful deletion", async () => {
    const user = userEvent.setup()
    render(<DeleteAccountCard hasPassword={false} />)
    await user.click(screen.getByRole("button", { name: "Delete my account" }))
    expect(screen.getByRole("button", { name: "Close" })).toHaveFocus()
    await user.type(screen.getByLabelText(/type delete to confirm/i), "DELETE")
    await user.click(
      screen.getByRole("button", { name: "Delete account permanently" }),
    )
    await waitFor(() => expect(mocks.replace).toHaveBeenCalled())
    expect(mocks.clearPrivateOfflineData).toHaveBeenCalledOnce()
    expect(mocks.replace).toHaveBeenCalledWith("/sign-out?reason=deleted")
    expect(mocks.push).not.toHaveBeenCalled()
  })
})
