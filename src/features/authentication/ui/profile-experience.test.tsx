import { renderToString } from "react-dom/server"
import { InstallProvider } from "@/features/offline/components/pwa-install-card"
import { act, render, screen, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { ProfileExperience } from "./profile-experience"

vi.mock("@/features/reminders/application/push-actions", () => ({}))
vi.mock("@/features/reminders/application/actions", () => ({
  updateTimezoneAction: vi.fn(),
}))
vi.mock("@/features/onboarding/application/actions", () => ({
  confirmOnboardingTimezoneAction: vi.fn(),
}))
const navigation = vi.hoisted(() => ({
  pathname: "/profile",
  bfcacheId: "profile-entry",
  refresh: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  usePathname: () => navigation.pathname,
  useRouter: () => navigation,
}))

vi.mock("@/features/authentication/ui/account-settings-forms", () => ({
  AccountSettingsForms: ({
    onUpdated,
  }: {
    onUpdated: (kind: "name") => void
  }) => (
    <div>
      Edit account forms
      <button onClick={() => onUpdated("name")} type="button">
        Finish name update
      </button>
    </div>
  ),
}))

const logout = vi.hoisted(() => vi.fn())
vi.mock("@/features/offline/components/offline-logout-button", () => ({
  useLogout: () => ({ logout, pending: false }),
}))

const cookie = vi.hoisted(() => ({ openPreferences: vi.fn() }))
vi.mock("@/features/privacy/ui/cookie-consent-provider", () => ({
  useCookieConsent: () => ({
    consent: "essential",
    openPreferences: cookie.openPreferences,
  }),
}))

vi.mock("@/features/authentication/ui/security-data-panel", () => ({
  SessionsCard: ({
    onRequestSignOutAll,
  }: {
    onRequestSignOutAll?: () => void
  }) => (
    <div>
      Signed-in devices list
      {onRequestSignOutAll ? (
        <button type="button" onClick={onRequestSignOutAll}>
          Sign out of all devices
        </button>
      ) : null}
    </div>
  ),
  SignOutAllConfirmation: ({
    onOpenChange,
    open,
  }: {
    onOpenChange: (open: boolean) => void
    open: boolean
  }) =>
    open ? (
      <div role="alertdialog" aria-label="Sign out of all devices?">
        <button type="button" onClick={() => onOpenChange(false)}>
          Cancel
        </button>
      </div>
    ) : null,
}))

vi.mock("@/features/authentication/ui/profile-photo-editor", () => ({
  ProfilePhotoEditor: () => (
    <button aria-label="Add profile photo" type="button">
      Add photo
    </button>
  ),
}))

const emailConsent = { changedAt: null, enabled: true, version: 1 } as const

const session = (id: string) => ({
  createdAt: "2026-08-12T10:00:00.000Z",
  expiresAt: "2026-09-12T10:00:00.000Z",
  id,
  ipAddress: "203.0.113.4",
  userAgent: "Mozilla/5.0 (iPhone)",
})

function renderProfile(
  name = "Ada Lovelace",
  sessions = [session("s1"), session("s2")],
) {
  return render(
    <InstallProvider>
      <ProfileExperience
        currentSessionId="s1"
        email="ada@example.com"
        emailReminderConsent={emailConsent}
        initialSessions={sessions}
        joined="Aug 2026"
        name={name}
        role="owner"
        timezone="Asia/Kolkata"
        timezoneManual={false}
        settingsVersion={1}
        workspaceName="Ada's workspace"
      />
    </InstallProvider>,
  )
}

describe("ProfileExperience", () => {
  beforeEach(() => {
    navigation.pathname = "/profile"
    navigation.bfcacheId = `profile-${crypto.randomUUID()}`
    logout.mockClear()
    cookie.openPreferences.mockClear()
  })

  it("shows you at the top, then grouped rows that open what they name", () => {
    renderProfile()

    expect(
      screen.getByRole("heading", { level: 1, name: "Profile" }),
    ).toBeInTheDocument()
    expect(screen.getByText("Your account and preferences")).toBeVisible()
    expect(screen.getByText("Ada Lovelace")).toBeInTheDocument()
    expect(screen.getByText("ada@example.com")).toBeInTheDocument()
    expect(
      screen.getByRole("img", { name: "Verified email" }),
    ).toBeInTheDocument()
    expect(screen.getByText("Member since Aug 2026")).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Add profile photo" }),
    ).toBeInTheDocument()

    expect(screen.queryByRole("region", { name: "Tasks" })).toBeNull()
    for (const name of ["All tasks", "Lists", "Trash"]) {
      expect(screen.queryByRole("link", { name })).toBeNull()
    }

    const preferences = screen.getByRole("region", { name: "Preferences" })
    expect(
      within(preferences).getByRole("button", { name: /Time zone\s*Kolkata/u }),
    ).toHaveAttribute("aria-haspopup", "dialog")
    expect(
      within(preferences).getByRole("button", { name: /Notifications/u }),
    ).toHaveAttribute("aria-haspopup", "dialog")
    expect(
      within(preferences).getByRole("button", { name: /Install the app/u }),
    ).toHaveAttribute("aria-haspopup", "dialog")

    const privacy = screen.getByRole("region", { name: "Privacy & security" })
    expect(
      within(privacy).getByRole("button", {
        name: /Devices\s*2 active sessions/u,
      }),
    ).toBeInTheDocument()
    expect(
      within(privacy).getByRole("link", { name: /Data & consent/u }),
    ).toHaveAttribute("href", "/profile/data")
    expect(
      within(privacy).queryByRole("link", { name: /Download my data/u }),
    ).toBeNull()

    const help = screen.getByRole("region", { name: "Help" })
    for (const [label, href] of [
      ["Contact us", "/contact"],
      ["About Traketo", "/about"],
      ["Privacy", "/privacy"],
      ["Terms of Service", "/terms"],
    ] as const) {
      expect(within(help).getByRole("link", { name: label })).toHaveAttribute(
        "href",
        href,
      )
    }
    expect(
      within(help).getByRole("link", { name: "Report a problem" }),
    ).toHaveAttribute("href", "/profile/report")
    expect(screen.queryByText(/password/iu)).not.toBeInTheDocument()
  })

  it("hydrates the time zone deep link inside the device frame without replacing the profile", async () => {
    navigation.pathname = "/profile/timezone"
    const page = (
      <div id="app-device-viewport">
        <ProfileExperience
          currentSessionId="s1"
          email="ada@example.com"
          initialSessions={[]}
          joined="Aug 2026"
          name="Ada"
          timezone="Asia/Calcutta"
          timezoneManual
          settingsVersion={1}
        />
      </div>
    )
    const container = document.createElement("div")
    container.innerHTML = renderToString(page)
    document.body.appendChild(container)
    const frame = container.firstElementChild
    const onRecoverableError = vi.fn()
    render(page, { container, hydrate: true, onRecoverableError })
    expect(
      await screen.findByRole("dialog", { name: "Time zone" }),
    ).toBeInTheDocument()
    expect(onRecoverableError).not.toHaveBeenCalled()
    expect(container.firstElementChild).toBe(frame)
    expect(
      screen.getByText("Kolkata", { selector: ".pf-row__value" }),
    ).toBeInTheDocument()
    expect(screen.getByText("Kolkata", { selector: "b" })).toBeInTheDocument()
  })
  it("hides installation in standalone mode", () => {
    vi.stubGlobal("matchMedia", () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    try {
      renderProfile()
      expect(screen.queryByText("Install the app")).toBeNull()
    } finally {
      vi.unstubAllGlobals()
    }
  })
  it("captures installation before the sheet opens and hides the row after installation", async () => {
    const user = userEvent.setup()
    renderProfile()
    const prompt = vi.fn(async () => undefined)
    act(() => {
      window.dispatchEvent(
        Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
          prompt,
          userChoice: Promise.resolve({ outcome: "accepted" }),
        }),
      )
    })
    await user.click(screen.getByRole("button", { name: /Install the app/ }))
    expect(prompt).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: "Install Traketo" }))
    expect(prompt).toHaveBeenCalledOnce()
    act(() => {
      window.dispatchEvent(new Event("appinstalled"))
    })
    expect(screen.queryByText("Install the app")).toBeNull()
  })
  it("shows manual installation steps when the browser has no prompt", async () => {
    renderProfile()
    await userEvent.click(
      screen.getByRole("button", { name: /Install the app/ }),
    )
    expect(
      screen.getByRole("dialog", { name: "Install the app" }),
    ).toBeInTheDocument()
    expect(screen.getAllByRole("listitem")).toHaveLength(2)
  })
  it("opens notifications without offering retired scheduling tools", async () => {
    const user = userEvent.setup()
    renderProfile()
    await user.click(screen.getByRole("button", { name: /Notifications/ }))
    const dialog = screen.getByRole("dialog", { name: "Notifications" })
    expect(
      within(dialog).queryByRole("link", { name: "Manage task reminders" }),
    ).not.toBeInTheDocument()
    expect(
      await within(dialog).findByText(/Unavailable here/),
    ).toBeInTheDocument()
    await user.keyboard("{Escape}")
    expect(screen.queryByRole("dialog")).toBeNull()
  })
  it("discards unsaved time zone changes on close", async () => {
    const user = userEvent.setup()
    renderProfile()
    const row = screen.getByRole("button", { name: /Time zone Kolkata/ })
    await user.click(row)
    await user.click(screen.getByRole("switch"))
    await user.click(
      screen.getByRole("button", { name: /selected time zone/i }),
    )
    await user.keyboard("{Escape}")
    expect(
      screen.getByRole("dialog", { name: "Time zone" }),
    ).toBeInTheDocument()
    await user.click(screen.getByRole("button", { name: "Close" }))
    await user.click(row)
    expect(screen.getByRole("switch")).toBeChecked()
  })
  it("shows a single session without assuming the device is a phone", () => {
    renderProfile("Ada Lovelace", [session("s1")])
    expect(
      screen.getByRole("button", { name: "Devices 1 active session" }),
    ).toBeVisible()
  })

  it("opens Edit profile from your card and confirms an update", async () => {
    const user = userEvent.setup()
    renderProfile()

    await user.click(screen.getByRole("button", { name: /Edit profile/u }))
    const sheet = screen.getByRole("dialog", { name: "Edit profile" })
    expect(within(sheet).getByText("Edit account forms")).toBeInTheDocument()

    await user.click(
      within(sheet).getByRole("button", { name: "Finish name update" }),
    )
    expect(
      screen.queryByRole("dialog", { name: "Edit profile" }),
    ).not.toBeInTheDocument()
    // The compact non-blocking confirmation pill follows the sheet.
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(screen.getByRole("status")).toHaveTextContent(/name updated/iu)
  })

  it("lists devices in a sheet, and opens cookie preferences", async () => {
    const user = userEvent.setup()
    renderProfile()

    await user.click(screen.getByRole("button", { name: /Devices/u }))
    const sheet = screen.getByRole("dialog", { name: "Devices" })
    expect(
      within(sheet).getByText("Signed-in devices list"),
    ).toBeInTheDocument()
    await user.click(within(sheet).getByRole("button", { name: "Close" }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: /Cookie preferences\s*Essential/u }),
    )
    expect(cookie.openPreferences).toHaveBeenCalled()
  })

  it("signs out from its own button", async () => {
    const user = userEvent.setup()
    renderProfile()

    await user.click(screen.getByRole("button", { name: "Sign out" }))
    expect(logout).toHaveBeenCalled()
  })

  it("closes Devices before opening Sign out of all devices? and cancels both", async () => {
    const user = userEvent.setup()
    renderProfile()

    await user.click(screen.getByRole("button", { name: /Devices/u }))
    const devicesSheet = screen.getByRole("dialog", { name: "Devices" })
    await user.click(
      within(devicesSheet).getByRole("button", {
        name: "Sign out of all devices",
      }),
    )

    expect(screen.queryByRole("dialog", { name: "Devices" })).toBeNull()
    const confirm = screen.getByRole("alertdialog", {
      name: "Sign out of all devices?",
    })
    await user.click(within(confirm).getByRole("button", { name: "Cancel" }))

    expect(screen.queryByRole("alertdialog")).toBeNull()
    expect(screen.queryByRole("dialog")).toBeNull()
  })

  it("replaces the legacy demo hunter placeholder", () => {
    renderProfile("Demo Hunter")

    expect(screen.getByText("Demo User")).toBeInTheDocument()
    expect(screen.queryByText(/hunter/iu)).not.toBeInTheDocument()
  })
})
