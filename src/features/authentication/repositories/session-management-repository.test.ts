// @vitest-environment node

import { describe, expect, it, vi } from "vitest"

import type { DatabaseExecutor } from "@/db/client"
import { listActiveSessionRecords } from "./session-management-repository"

describe("active sessions", () => {
  it("returns sessions even when their network or client details look unusual", async () => {
    const now = new Date()
    const records = [
      {
        createdAt: now,
        expiresAt: new Date(now.getTime() + 60_000),
        id: "first",
        ipAddress: "127.0.0.1",
        userAgent: "Mozilla/5.0",
      },
      {
        createdAt: now,
        expiresAt: new Date(now.getTime() + 60_000),
        id: "second",
        ipAddress: "203.0.113.4",
        userAgent: "HeadlessChrome",
      },
    ]
    const orderBy = vi.fn().mockResolvedValue(records)
    const database = {
      select: () => ({
        from: () => ({ where: () => ({ orderBy }) }),
      }),
    } as unknown as DatabaseExecutor

    await expect(
      listActiveSessionRecords(database, "owner", now),
    ).resolves.toEqual(records)
  })
})
