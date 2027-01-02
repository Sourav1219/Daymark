import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  confirmOnboardingTimezoneAction: vi.fn(),
  refresh: vi.fn(),
  updateTimezoneAction: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}))
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }))
vi.mock("@/features/onboarding/application/actions", () => ({
  confirmOnboardingTimezoneAction: mocks.confirmOnboardingTimezoneAction,
}))
vi.mock("@/features/reminders/application/actions", () => ({
  updateTimezoneAction: mocks.updateTimezoneAction,
}))

import { TimezoneSettings } from "@/features/reminders/components/timezone-settings"

describe("TimezoneSettings", () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockReset())
    vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockReturnValue({
      timeZone: "Asia/Kolkata",
    } as Intl.ResolvedDateTimeFormatOptions)
  })

  it("saves a hand-picked timezone with the current version", async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    mocks.updateTimezoneAction.mockResolvedValue({
      data: { timezone: "Europe/London", version: 3 },
      ok: true,
    })
    render(
      <TimezoneSettings
        onSaved={onSaved}
        manual={false}
        timezone="UTC"
        version={2}
      />,
    )

    await user.click(screen.getByRole("switch"))
    await user.click(
      screen.getByRole("button", { name: /selected time zone/i }),
    )
    const input = screen.getByRole("searchbox")
    await user.type(input, "zzzz")
    expect(screen.getByRole("status")).toHaveTextContent("No matching")
    await user.clear(input)
    await user.type(input, "lon")
    await user.click(screen.getByRole("button", { name: /London/ }))
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    expect(mocks.updateTimezoneAction).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: /save time zone/i }))

    await waitFor(() => expect(mocks.updateTimezoneAction).toHaveBeenCalled())
    const formData = mocks.updateTimezoneAction.mock.calls[0]?.[1] as FormData
    expect(formData.get("timezone")).toBe("Europe/London")
    expect(formData.get("expectedVersion")).toBe("2")
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(onSaved).toHaveBeenCalledWith({
      fromTimezone: "UTC",
      mode: "manual",
      toTimezone: "Europe/London",
    })
  })

  it("hands a manual choice back to the device timezone", async () => {
    const user = userEvent.setup()
    const onSaved = vi.fn()
    mocks.confirmOnboardingTimezoneAction.mockResolvedValue({
      data: { version: 4 },
      ok: true,
    })
    render(
      <TimezoneSettings
        onSaved={onSaved}
        manual
        timezone="Europe/London"
        version={3}
      />,
    )

    expect(
      screen.getByRole("button", { name: /save time zone/i }),
    ).toBeDisabled()
    await user.click(screen.getByRole("switch"))
    expect(mocks.confirmOnboardingTimezoneAction).not.toHaveBeenCalled()
    await user.click(screen.getByRole("button", { name: /save time zone/i }))
    expect(mocks.confirmOnboardingTimezoneAction).toHaveBeenCalledWith({
      expectedVersion: 3,
      timezone: "Asia/Kolkata",
    })
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(onSaved).toHaveBeenCalledWith({
      fromTimezone: "Europe/London",
      mode: "device",
      toTimezone: "Asia/Kolkata",
    })
  })

  it("disables saving when returning to the current mode", async () => {
    const user = userEvent.setup()
    render(
      <TimezoneSettings
        onSaved={vi.fn()}
        manual={false}
        timezone="Asia/Kolkata"
        version={1}
      />,
    )

    expect(screen.getByRole("switch")).toBeChecked()
    const save = screen.getByRole("button", { name: /save time zone/i })
    expect(save).toBeDisabled()
    await user.click(screen.getByRole("switch"))
    expect(save).toBeEnabled()
    await user.click(screen.getByRole("switch"))
    expect(save).toBeDisabled()
  })
})
