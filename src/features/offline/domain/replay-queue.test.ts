import { expect, it } from "vitest"

import type { OfflineMutation } from "@/features/offline/domain/types"
import { replayableOfflineMutations, withExpectedVersion } from "./replay-queue"

function completion(
  id: string,
  questId: string,
  status: OfflineMutation["status"] = "pending",
): OfflineMutation {
  return {
    id,
    type: "complete",
    createdAt: "2026-08-20T12:00:00.000Z",
    payload: { questId, expectedVersion: 2, title: "Draft" },
    scopeKey: "account:workspace",
    workspaceId: "workspace",
    conflict: null,
    status,
  }
}

it("keeps the exact preceding mutation across interruption and never advances a conflict", () => {
  const prior = { id: "previous", version: 3 }
  const queued = completion("next", "task")
  const advanced = withExpectedVersion(queued, prior)
  expect(advanced.payload).toMatchObject({
    previousMutationId: "previous",
    expectedVersion: 3,
  })
  expect(withExpectedVersion(advanced, prior)).toBe(advanced)
  const held = completion("hold", "task", "conflict")
  expect(withExpectedVersion(held, prior)).toBe(held)
})
it("holds later changes to the conflicted task while syncing other tasks", () => {
  const conflict = completion("01", "first", "conflict")
  const dependent = completion("02", "first")
  const independent = completion("03", "second")
  expect(
    replayableOfflineMutations([dependent, independent, conflict]),
  ).toEqual([independent])
  expect(replayableOfflineMutations([dependent, independent])).toEqual([
    dependent,
    independent,
  ])
})
