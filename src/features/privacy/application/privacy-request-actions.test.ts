// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  cookies: { get: vi.fn(), set: vi.fn() },
  createPrivacyRequest: vi.fn(),
  enforceRateLimit: vi.fn(),
  getCurrentUser: vi.fn(),
  getDatabase: vi.fn(),
  logSecurityEvent: vi.fn(),
  listPrivacyRequestsForBrowser: vi.fn(),
  revalidatePath: vi.fn(),
}))

vi.mock("next/cache", () => ({ revalidatePath: mocks.revalidatePath }))
vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue(mocks.cookies),
  headers: vi.fn().mockResolvedValue(new Headers()),
}))
vi.mock("@/db/client", () => ({ getDatabase: mocks.getDatabase }))
vi.mock("@/features/authentication/server/authorization", () => ({
  getCurrentUser: mocks.getCurrentUser,
}))
vi.mock("@/features/privacy/repositories/privacy-request-repository", () => ({
  createPrivacyRequest: mocks.createPrivacyRequest,
  listPrivacyRequestsForBrowser: mocks.listPrivacyRequestsForBrowser,
}))
vi.mock("@/lib/observability/logger", () => ({
  logSecurityEvent: mocks.logSecurityEvent,
}))
vi.mock("@/lib/rate-limit/rate-limiter", () => ({
  enforceRateLimit: mocks.enforceRateLimit,
}))

import { submitPrivacyRequestAction } from "./privacy-request-actions"
import { getGuestPrivacyRequests } from "@/features/privacy/queries/guest-privacy-receipt"

function requestForm(details = "Please correct my recorded legal name.") {
  const formData = new FormData()
  formData.set("details", details)
  formData.set("guestEmail", "spoofed@example.com")
  formData.set("type", "correction")
  return formData
}

describe("submitPrivacyRequestAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.enforceRateLimit.mockResolvedValue(null)
    mocks.getDatabase.mockReturnValue({})
    mocks.cookies.get.mockReturnValue(undefined)
    mocks.getCurrentUser.mockResolvedValue({
      email: "owner@example.com",
      id: "8245084b-e2c9-43c0-97c1-6ee8420d4a88",
    })
    mocks.createPrivacyRequest.mockImplementation((_database, input) =>
      Promise.resolve({
        createdAt: "2026-09-11T00:00:00.000Z",
        details: input.details,
        id: "2f311add-12a2-419f-9445-d4e8499a1ab0",
        status: "submitted",
        ticketNumber: input.ticketNumber,
        type: "Correction & Rectification",
      }),
    )
  })

  it("persists an authenticated request under the session identity", async () => {
    const result = await submitPrivacyRequestAction(null, requestForm())

    expect(result).toMatchObject({
      data: {
        request: {
          status: "submitted",
          type: "Correction & Rectification",
        },
      },
      ok: true,
    })
    expect(mocks.createPrivacyRequest).toHaveBeenCalledWith(
      {},
      expect.objectContaining({
        requesterEmail: "owner@example.com",
        type: "correction",
        userId: "8245084b-e2c9-43c0-97c1-6ee8420d4a88",
      }),
    )
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/privacy")
  })

  it("rejects incomplete details before touching authentication or storage", async () => {
    await expect(
      submitPrivacyRequestAction(null, requestForm("Too short")),
    ).resolves.toMatchObject({
      error: { code: "VALIDATION_ERROR" },
      ok: false,
    })
    expect(mocks.getCurrentUser).not.toHaveBeenCalled()
    expect(mocks.createPrivacyRequest).not.toHaveBeenCalled()
  })

  it("records and reloads a guest ticket through an opaque browser receipt", async () => {
    mocks.getCurrentUser.mockResolvedValue(null)

    const result = await submitPrivacyRequestAction(null, requestForm())
    expect(result?.ok).toBe(true)
    const [, receipt] = mocks.cookies.set.mock.calls[0] ?? []
    expect(mocks.cookies.set).toHaveBeenCalledWith(
      "traketo-privacy-receipt",
      expect.stringMatching(/^[0-9a-f]{64}$/u),
      expect.objectContaining({
        httpOnly: true,
        path: "/privacy",
        sameSite: "strict",
      }),
    )
    const [, request] = mocks.createPrivacyRequest.mock.calls[0] ?? []
    expect(request).toMatchObject({
      userId: null,
      browserReceiptHash: expect.any(String),
    })
    expect(request.browserReceiptHash).not.toBe(receipt)

    mocks.cookies.get.mockReturnValue({ value: receipt })
    mocks.listPrivacyRequestsForBrowser.mockResolvedValue(
      result?.ok ? [result.data.request] : [],
    )
    await expect(getGuestPrivacyRequests()).resolves.toHaveLength(1)
    expect(mocks.listPrivacyRequestsForBrowser).toHaveBeenCalledWith(
      {},
      request.browserReceiptHash,
    )
  })
})
