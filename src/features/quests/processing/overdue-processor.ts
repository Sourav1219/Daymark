import "server-only"

import type { Database } from "@/db/client"
import {
  failOverdueQuests,
  resumePendingSchedules,
} from "@/features/quests/mutations/quest-mutation-service"
import { QuestServiceError } from "@/features/quests/domain/errors"
import {
  pendingScheduleCandidates,
  overdueBacklog,
  listOverdueSweepCandidates,
} from "@/features/quests/repositories/quest-repository"
import { findWorkspaceAccess } from "@/features/workspaces/infrastructure/workspace-access-repository"

// Keep the per-owner transaction small even when one workspace has years
// of work. Give each eligible pair a turn before revisiting a busy owner.
export async function processOverdueQuests(
  database: Database,
  options: Readonly<{
    now?: Date
    ownerLimit?: number
    budgetMs?: number
  }> = {},
) {
  const now = options.now ?? new Date()
  const budget = Math.max(0, Math.min(options.budgetMs ?? 35000, 35000))
  const deadline = performance.now() + budget
  const previouslyPending = await resumePendingSchedules(
    database,
    Date.now() + Math.min(5000, budget),
    { now: options.now },
  )
  const limit =
    options.ownerLimit === undefined
      ? Infinity
      : Math.max(1, Math.min(200, options.ownerLimit))
  let failed = 0,
    skipped = 0,
    xpLost = 0,
    attempts = 0,
    batches = 0,
    roundStart = 0
  const owners = new Set<string>()
  const visited: string[] = []
  while (attempts < limit && performance.now() < deadline) {
    const candidates = await listOverdueSweepCandidates(
      database,
      now,
      Math.min(50, limit - attempts),
      visited,
    )
    if (!candidates.length) {
      if (!visited.length || failed === roundStart) break
      roundStart = failed
      visited.length = 0
      continue
    }
    batches++
    for (const candidate of candidates) {
      if (performance.now() >= deadline) break
      const key = `${candidate.workspaceId}/${candidate.userId}`
      visited.push(key)
      attempts++
      const access = await findWorkspaceAccess(database, candidate)
      if (!access) {
        skipped++
        continue
      }
      try {
        const result = await failOverdueQuests(database, access, now, {
          deadline,
          limit: 10,
        })
        if (result.skipped) skipped++
        if (result.failed) owners.add(key)
        failed += result.failed
        xpLost += result.xpLost
      } catch (error) {
        if (!(error instanceof QuestServiceError && error.code === "FORBIDDEN"))
          throw error
        skipped++
      }
    }
  }
  const backlog = await overdueBacklog(database, now)
  const remaining = backlog.remainingTasks > 0
  return {
    failed,
    owners: owners.size,
    skipped,
    xpLost,
    batches,
    remaining,
    ...backlog,
    schedulingPending: failed
      ? (await pendingScheduleCandidates(database, 1)).length > 0
      : previouslyPending,
    budgetExhausted: remaining && performance.now() >= deadline,
  }
}

export type OverdueProcessorSummary = Awaited<
  ReturnType<typeof processOverdueQuests>
>
