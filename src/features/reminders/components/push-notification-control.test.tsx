import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PushNotificationControl } from "./push-notification-control"

const mocks = vi.hoisted(() => ({
  disablePushNotifications: vi.fn(async () => true),
  enablePushNotifications: vi.fn(async () => true),
  getActivePushSubscription: vi.fn(
    async (): Promise<PushSubscription | null> => null,
  ),
  supportsPushNotifications: vi.fn(() => true),
}))

vi.mock("./automatic-push-enrollment", () => mocks)

describe("PushNotificationControl", () => {
  const requestPermission = vi.fn(
    async () => "granted" as NotificationPermission,
  )

  beforeEach(() => {
    Object.values(mocks).forEach((mock) => mock.mockClear())
    requestPermission.mockClear()
    mocks.getActivePushSubscription.mockResolvedValue(null)
    vi.stubGlobal("Notification", {
      permission: "default",
      requestPermission,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("explains the benefit before requesting browser permission", async () => {
    const user = userEvent.setup()
    const onChanged = vi.fn()
    render(
      <PushNotificationControl
        publicKey="test-public-key"
        onChanged={onChanged}
      />,
    )

    const toggle = await screen.findByRole("switch", {
      name: "Browser notifications",
    })
    expect(toggle).not.toBeChecked()
    expect(
      screen.getByText(/only reminders you create are sent/i),
    ).toBeInTheDocument()
    expect(screen.getByText("Notification preview")).toBeInTheDocument()
    expect(requestPermission).not.toHaveBeenCalled()
    await user.click(toggle)
    expect(requestPermission).toHaveBeenCalledOnce()
    expect(mocks.enablePushNotifications).toHaveBeenCalledWith(
      "test-public-key",
    )
    expect(toggle).toBeChecked()
    expect(onChanged).toHaveBeenCalledWith("enabled")
  })
  it("keeps notifications off if the browser prompt is dismissed", async () => {
    requestPermission.mockResolvedValueOnce("default")
    render(<PushNotificationControl publicKey="key" />)
    await userEvent.click(await screen.findByRole("switch"))
    expect(screen.getByRole("switch")).not.toBeChecked()
    expect(mocks.enablePushNotifications).not.toHaveBeenCalled()
  })
  it("rechecks blocked permission without asking the browser again", async () => {
    vi.stubGlobal("Notification", { permission: "denied", requestPermission })
    render(<PushNotificationControl publicKey="key" />)
    expect(
      await screen.findByText("Blocked by your browser"),
    ).toBeInTheDocument()
    expect(screen.queryByRole("switch")).toBeNull()
    vi.stubGlobal("Notification", { permission: "granted", requestPermission })
    await userEvent.click(screen.getByRole("button", { name: "Check again" }))
    expect(await screen.findByRole("switch")).not.toBeChecked()
    expect(requestPermission).not.toHaveBeenCalled()
  })
  it("can remove a blocked subscription", async () => {
    vi.stubGlobal("Notification", { permission: "denied", requestPermission })
    mocks.getActivePushSubscription.mockResolvedValue({} as PushSubscription)
    render(<PushNotificationControl publicKey="key" />)
    await userEvent.click(
      await screen.findByRole("button", { name: "Remove subscription" }),
    )
    expect(mocks.disablePushNotifications).toHaveBeenCalledOnce()
    expect(screen.queryByText("Remove subscription")).toBeNull()
  })
  it("offers an easy disable control for an active subscription", async () => {
    const user = userEvent.setup()
    const onChanged = vi.fn()
    Object.defineProperty(Notification, "permission", {
      configurable: true,
      value: "granted",
    })
    mocks.getActivePushSubscription.mockResolvedValue({} as PushSubscription)
    render(
      <PushNotificationControl
        publicKey="test-public-key"
        onChanged={onChanged}
      />,
    )

    await user.click(await screen.findByRole("switch", { checked: true }))

    await waitFor(() =>
      expect(mocks.disablePushNotifications).toHaveBeenCalledOnce(),
    )
    expect(
      await screen.findByRole("switch", { checked: false }),
    ).toBeInTheDocument()
    expect(onChanged).toHaveBeenCalledWith("disabled")
  })

  it("reports failed when enabling notifications returns false or throws", async () => {
    const user = userEvent.setup()
    const onChanged = vi.fn()
    mocks.enablePushNotifications.mockResolvedValueOnce(false)
    render(
      <PushNotificationControl
        publicKey="test-public-key"
        onChanged={onChanged}
      />,
    )

    const toggle = await screen.findByRole("switch", {
      name: "Browser notifications",
    })
    await user.click(toggle)
    await waitFor(() => expect(onChanged).toHaveBeenCalledWith("failed"))
    expect(toggle).not.toBeChecked()

    mocks.enablePushNotifications.mockRejectedValueOnce(new Error("boom"))
    await user.click(toggle)
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(2))
    expect(onChanged).toHaveBeenLastCalledWith("failed")
    expect(toggle).not.toBeChecked()
  })
})
