import { beforeEach, expect, it, vi } from "vitest"

import { isPrivacyTab, PrivacyPageContent } from "./privacy-page"

const mocks = vi.hoisted(() => ({
  currentUser: vi.fn(),
  guestRequests: vi.fn(),
  requests: vi.fn(),
  consent: vi.fn(),
  user: vi.fn(),
}))

vi.mock("@/db/client", () => ({ getDatabase: () => "db" }))
vi.mock("@/features/authentication/server/authorization", () => ({
  getCurrentUser: mocks.currentUser,
}))
vi.mock("@/features/privacy/queries/guest-privacy-receipt", () => ({
  getGuestPrivacyRequests: mocks.guestRequests,
}))
vi.mock("@/features/privacy/queries/privacy-centre-user", () => ({
  getPrivacyCentreUser: mocks.user,
}))
vi.mock("@/features/privacy/queries/consent-record-query", () => ({
  getConsentRecords: mocks.consent,
}))
vi.mock("@/features/privacy/repositories/privacy-request-repository", () => ({
  listPrivacyRequestsForUser: mocks.requests,
}))
vi.mock("@/features/privacy/ui/privacy-experience", () => ({
  PrivacyExperience: () => null,
}))

beforeEach(() => vi.resetAllMocks())

it("does not treat unknown or repeated query parameters as a privacy tab", () => {
  expect(isPrivacyTab(["rights"])).toBe(false)
  expect(isPrivacyTab("actions")).toBe(false)
  expect(isPrivacyTab("consent")).toBe(true)
})

it("only reads a guest receipt on the rights page", async () => {
  mocks.currentUser.mockResolvedValue(null)
  mocks.guestRequests.mockResolvedValue(["guest receipt"])
  const policy = await PrivacyPageContent({ initialTab: "policy" })
  expect(policy.props.initialRequests).toEqual([])
  expect(mocks.guestRequests).not.toHaveBeenCalled()
  const rights = await PrivacyPageContent({
    initialTab: "rights",
    initialRequestType: "correction",
  })
  expect(rights.props).toMatchObject({
    initialRequests: ["guest receipt"],
    initialRequestType: "correction",
    user: null,
    consentRecords: [],
  })
  expect(mocks.requests).not.toHaveBeenCalled()
  expect(mocks.consent).not.toHaveBeenCalled()
})

it("loads the signed-in account's records without using guest receipts", async () => {
  mocks.currentUser.mockResolvedValue({ id: "owner" })
  mocks.requests.mockResolvedValue(["own ticket"])
  mocks.consent.mockResolvedValue(["own consent"])
  const page = await PrivacyPageContent({
    initialTab: "rights",
    isSubpage: true,
  })
  expect(mocks.requests).toHaveBeenCalledWith("db", "owner")
  expect(mocks.consent).toHaveBeenCalledWith("owner")
  expect(mocks.guestRequests).not.toHaveBeenCalled()
  expect(page.props).toMatchObject({
    initialRequests: ["own ticket"],
    consentRecords: ["own consent"],
    isSubpage: true,
  })
})
