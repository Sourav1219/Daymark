import { afterEach, describe, expect, it, vi } from "vitest"

import { postOfflineMutation } from "./post-offline-mutation"
import type { OfflineMutation } from "../domain/types"

const mutation: OfflineMutation = {
  id: "queued-change",
  type: "complete",
  createdAt: "2026-08-20T12:00:00.000Z",
  payload: { questId: "task-id", expectedVersion: 2, title: "Draft" },
  conflict: null,
  scopeKey: "account:workspace",
  workspaceId: "workspace",
  status: "pending",
}

afterEach(() => vi.unstubAllGlobals())

describe("offline replay responses", () => {
  it("preserves the server version from a conflict response", async () => {
    const result = {
      mutationId: mutation.id,
      status: "conflict",
      conflict: {
        message: "Edited elsewhere",
        serverQuest: {
          id: "task-id",
          status: "open",
          title: "Updated draft",
          version: 3,
        },
      },
    }
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json(result, { status: 409 })),
    )
    await expect(postOfflineMutation(mutation)).resolves.toEqual(result)
  })

  it("keeps a forbidden change separate from session expiry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 403 })),
    )
    await expect(postOfflineMutation(mutation)).rejects.toThrow(
      "SYNC_REJECTED_PERMANENTLY",
    )
  })

  it("keeps a rate-limited change eligible for delayed retry", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(null, { status: 429, headers: { "Retry-After": "45" } }),
        ),
    )
    await expect(postOfflineMutation(mutation)).resolves.toEqual({
      status: "rate-limited",
      retryAfterMs: 45_000,
    })
  })
})
