import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  clearPrivateOfflineData: vi.fn(async () => undefined),
  enablePrivateOfflineData: vi.fn(async () => undefined),
  getOfflineStorageStatus: vi.fn(async () => ({
    enabled: false,
    locked: false,
  })),
  unlockPrivateOfflineData: vi.fn(async () => true),
}))

vi.mock("@/features/offline/storage/offline-database", () => ({
  clearPrivateOfflineData: mocks.clearPrivateOfflineData,
  enablePrivateOfflineData: mocks.enablePrivateOfflineData,
  getOfflineStorageStatus: mocks.getOfflineStorageStatus,
  offlinePasscodeMinLength: 8,
  offlineStorageChangedEvent: "storage-changed",
  unlockPrivateOfflineData: mocks.unlockPrivateOfflineData,
}))

import { OfflineStorageControl } from "./offline-storage-control"
import { storePendingOfflineNotice } from "./offline-storage-notice"

describe("OfflineStorageControl notices", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    window.sessionStorage.clear()
    mocks.getOfflineStorageStatus.mockResolvedValue({
      enabled: false,
      locked: false,
    })
  })

  it("consumes a pending enabled notice after reload and dismisses cleanly", async () => {
    const user = userEvent.setup()
    storePendingOfflineNotice("enabled")

    render(<OfflineStorageControl />)

    const status = await screen.findByRole("status", {
      name: "Offline storage enabled",
    })
    expect(status).toBeInTheDocument()
    expect(
      window.sessionStorage.getItem("traketo:offline-storage-notice"),
    ).toBe(null)

    await user.click(screen.getByRole("button", { name: "Dismiss" }))
    expect(
      screen.queryByRole("status", { name: "Offline storage enabled" }),
    ).not.toBeInTheDocument()
  })

  it("shows unlocked pill on success and keeps wrong passcode inline", async () => {
    const user = userEvent.setup()
    mocks.getOfflineStorageStatus.mockResolvedValue({
      enabled: true,
      locked: true,
    })
    mocks.unlockPrivateOfflineData.mockResolvedValueOnce(false)

    render(<OfflineStorageControl />)

    const input = await screen.findByLabelText("Offline passcode")
    await user.type(input, "wrong-pass")
    await user.click(
      screen.getByRole("button", { name: "Unlock offline data" }),
    )

    expect(
      await screen.findByText("The offline passcode is incorrect."),
    ).toBeInTheDocument()
    expect(
      screen.queryByRole("status", { name: "Offline storage unlocked" }),
    ).not.toBeInTheDocument()

    mocks.unlockPrivateOfflineData.mockResolvedValueOnce(true)
    await user.clear(input)
    await user.type(input, "right-pass")
    await user.click(
      screen.getByRole("button", { name: "Unlock offline data" }),
    )

    expect(
      await screen.findByRole("status", { name: "Offline storage unlocked" }),
    ).toBeInTheDocument()
  })

  it("shows cleared pill and calls onCleared when clearing data", async () => {
    const user = userEvent.setup()
    const onCleared = vi.fn()
    mocks.getOfflineStorageStatus.mockResolvedValue({
      enabled: true,
      locked: false,
    })

    render(<OfflineStorageControl onCleared={onCleared} />)

    const clearBtn = await screen.findByRole("button", {
      name: "Clear offline data",
    })
    await user.click(clearBtn)

    await waitFor(() => expect(onCleared).toHaveBeenCalledOnce())
    expect(
      screen.getByRole("status", { name: "Offline storage cleared" }),
    ).toBeInTheDocument()
  })
})
