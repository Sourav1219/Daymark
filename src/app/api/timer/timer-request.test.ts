// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

import { POST as stop } from "./stop/route"
import { POST as suspend } from "./suspend/route"

const mocks = vi.hoisted(() => ({
  authorize: vi.fn(),
  limit: vi.fn(),
  stop: vi.fn(),
  suspend: vi.fn(),
}))
vi.mock("@/db/client", () => ({ getDatabase: () => "db" }))
vi.mock("@/features/authentication/server/authorization", () => ({
  requireWorkspaceAccess: mocks.authorize,
}))
vi.mock("@/lib/rate-limit/rate-limiter", () => ({
  enforceRateLimit: mocks.limit,
}))
vi.mock("@/features/timer/mutations/timer-mutation-service", () => ({
  stopActiveTimer: mocks.stop,
  suspendActiveTimer: mocks.suspend,
}))

const sessionId = "11111111-2222-4333-8444-555555555555"
const body = JSON.stringify({ sessionId })
const origin = "https://vitest.example.test"
const access = { userId: "owner", workspaceId: "workspace" }

describe.each([
  ["stop", stop],
  ["suspend", suspend],
] as const)("%s timer", (action, post) => {
  beforeEach(() => {
    vi.resetAllMocks()
    mocks.authorize.mockResolvedValue(access)
  })

  function send(payload: string, site = origin) {
    return post(
      new Request(origin + "/api/timer/" + action, {
        method: "POST",
        headers: { origin: site },
        body: payload,
      }),
    )
  }

  it.each([
    [403, body, "https://elsewhere.example"],
    [413, "é".repeat(513), origin],
    [400, "{", origin],
    [422, "{}", origin],
  ] as const)(
    "rejects invalid input with %i before accessing the workspace",
    async (status, payload, site) => {
      const response = await send(payload, site)
      expect(response.status).toBe(status)
      expect(response.headers.get("Cache-Control")).toContain("no-store")
      expect(mocks.authorize).not.toHaveBeenCalled()
      expect(mocks.stop).not.toHaveBeenCalled()
      expect(mocks.suspend).not.toHaveBeenCalled()
    },
  )

  it("enforces the workspace user's rate limit before mutating", async () => {
    mocks.limit.mockResolvedValue({ success: false })
    expect((await send(body)).status).toBe(429)
    expect(mocks.limit).toHaveBeenCalledWith(
      expect.objectContaining({ userId: access.userId, policy: "default" }),
    )
    expect(mocks.stop).not.toHaveBeenCalled()
    expect(mocks.suspend).not.toHaveBeenCalled()
  })

  it("runs only the corresponding mutation and returns a private empty response", async () => {
    const response = await send(body)
    expect(response.status).toBe(204)
    expect(response.headers.get("Vary")).toBe("Cookie")
    expect(response.headers.get("Cache-Control")).toBe(
      "private, no-store, max-age=0",
    )
    expect(mocks[action]).toHaveBeenCalledExactlyOnceWith(
      "db",
      access,
      sessionId,
      expect.any(Date),
    )
    expect(
      action === "stop" ? mocks.suspend : mocks.stop,
    ).not.toHaveBeenCalled()
  })
})
