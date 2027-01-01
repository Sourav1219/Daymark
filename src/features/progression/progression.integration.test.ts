// @vitest-environment node

import { randomUUID } from "node:crypto"

import { count, eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import { createDatabase, type Database } from "@/db/client"
import {
  activityEvents,
  gates,
  labels,
  questLabels,
  tasks,
  userProgression,
  userSettings,
  users,
  workspaces,
  xpLedger,
} from "@/db/schema"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import {
  getCurrentCompletionStreak,
  getDailyXpSummary,
  getProgressionDashboard,
} from "@/features/progression/queries/progression-query-service"
import {
  classifyQuest,
  completeQuest,
  createQuest,
  failOverdueQuests,
  reopenQuest,
  restoreQuest,
  softDeleteQuest,
} from "@/features/quests/mutations/quest-mutation-service"
import { createQuestSchema } from "@/features/quests/validation/quest-validation"
import { provisionPersonalWorkspace } from "@/features/workspaces/application/provision-personal-workspace"
import { findWorkspaceAccess } from "@/features/workspaces/infrastructure/workspace-access-repository"
import { clearReminderFixtures } from "@/test/clear-reminder-fixtures"

const testDatabaseUrl = process.env.TEST_DATABASE_URL
const integrationDescribe = testDatabaseUrl
  ? describe.sequential
  : describe.skip

async function seedAccess(database: Database): Promise<AccessContext> {
  const userId = randomUUID()
  await database.insert(users).values({
    email: `progress-${userId}@example.com`,
    id: userId,
    name: "Progress Hunter",
  })
  const workspaceId = await provisionPersonalWorkspace(database, {
    id: userId,
    name: "Progress Hunter",
  })
  const access = await findWorkspaceAccess(database, { userId, workspaceId })
  if (!access) throw new Error("Expected progression fixture access")
  return access
}

/**
 * Keep creation before simulated offline actions even when the database
 * clock is ahead of the test clock.
 */
async function createSeasonedQuest(
  database: Database,
  access: AccessContext,
  command: ReturnType<typeof questCommand>,
) {
  const quest = await createQuest(database, access, command)
  await database
    .update(tasks)
    .set({ createdAt: new Date("2000-01-01T00:00:00.000Z") })
    .where(eq(tasks.id, quest.id))
  return quest
}

function questCommand(
  priority: "critical" | "high" | "medium" = "critical",
  overrides: Record<string, unknown> = {},
) {
  return createQuestSchema.parse({
    description: "A progression integration Quest.",
    dueAt: "",
    priority,
    startAt: "",
    title: `Progression ${priority} Quest`,
    ...overrides,
  })
}

integrationDescribe("server-authoritative progression", () => {
  let database: Database
  let access: AccessContext

  beforeAll(() => {
    if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required")
    database = createDatabase(testDatabaseUrl)
  })

  beforeEach(async () => {
    await clearReminderFixtures(database)
    await database.delete(questLabels)
    await database.delete(tasks)
    await database.delete(labels)
    await database.delete(gates)
    await database.delete(workspaces)
    await database.delete(users)
    access = await seedAccess(database)
  })

  afterAll(async () => {
    if (database) await database.$client.end({ timeout: 2 })
  })

  it.each([false, true])(
    "keeps offline creation eligibility after classification (created offline %s)",
    async (createdOffline) => {
      const mutation = createdOffline ? randomUUID() : undefined
      const quest = await createQuest(
        database,
        access,
        questCommand("high"),
        mutation,
        mutation,
      )
      const edit = await classifyQuest(
        database,
        access,
        { questId: quest.id, expectedVersion: quest.version, priority: "high" },
        randomUUID(),
      )
      const result = await completeQuest(database, access, {
        questId: quest.id,
        expectedVersion: edit.version,
      })
      expect(result.progression?.xpDelta).toBe(35)
    },
  )

  it("reverses and restores completed descendants exactly once with their parent", async () => {
    const parent = await createQuest(database, access, questCommand())
    const child = await createSeasonedQuest(
      database,
      access,
      questCommand("high", { parentTaskId: parent.id }),
    )
    await completeQuest(database, access, {
      questId: child.id,
      expectedVersion: child.version,
    })
    const deleted = await softDeleteQuest(database, access, {
      questId: parent.id,
      expectedVersion: parent.version,
    })
    expect(deleted.progression?.totalXp).toBe(0)
    const restored = await restoreQuest(database, access, {
      questId: parent.id,
      expectedVersion: deleted.version,
    })
    expect(restored.progression?.totalXp).toBe(35)
    expect(
      (await database.select().from(xpLedger))
        .map((row) => row.xpDelta)
        .sort((a, b) => a - b),
    ).toEqual([-35, 35, 35])
  })

  it.each([
    ["at the boundary", 86_400_000, 0, 50],
    ["outside the boundary", 86_400_001, 0, 0],
    ["several days later", 259_200_000, 0, 0],
    ["after the deadline", 5000, 1, 0],
    ["future clock", -1, 0, 0],
    ["before creation", 1000, 0, 0],
    ["legacy entry", 5000, 0, 0],
  ] as const)(
    "reconciles an offline completion %s",
    async (scenario, lag, offset, expected) => {
      const dueAt = new Date("2026-08-08T23:59:59Z")
      const quest = await createSeasonedQuest(
        database,
        access,
        questCommand("critical", { dueAt }),
      )
      const recordedAt = new Date(dueAt.getTime() + offset)
      const syncedAt = new Date(recordedAt.getTime() + lag)
      if (scenario === "before creation")
        await database
          .update(tasks)
          .set({ createdAt: syncedAt })
          .where(eq(tasks.id, quest.id))
      const result = await completeQuest(
        database,
        access,
        { expectedVersion: quest.version, questId: quest.id },
        syncedAt,
        randomUUID(),
        scenario === "legacy entry" ? undefined : recordedAt,
      )
      expect(result.progression?.xpDelta).toBe(expected)
      const [task] = await database.select().from(tasks)
      expect(task?.status).toBe("completed")
      if (
        lag >= 0 &&
        scenario !== "before creation" &&
        scenario !== "legacy entry"
      )
        expect(task?.completedAt).toEqual(recordedAt)
    },
  )

  it("reverses only the intervening sweep once, keeping the scheduled timezone across midnight", async () => {
    await database.update(userSettings).set({ timezone: "America/New_York" })
    const dueAt = new Date("2026-08-09T03:59:00Z")
    const earned = await createSeasonedQuest(database, access, questCommand())
    await completeQuest(
      database,
      access,
      { expectedVersion: 1, questId: earned.id },
      new Date("2026-08-08T15:00Z"),
    )
    const quest = await createSeasonedQuest(
      database,
      access,
      questCommand("high", { dueAt }),
    )
    await database.update(userSettings).set({ timezone: "Asia/Tokyo" })
    const syncedAt = new Date("2026-08-09T06:00Z")
    expect(await failOverdueQuests(database, access, syncedAt)).toEqual({
      failed: 1,
      xpLost: 35,
    })
    const command = { expectedVersion: 1, questId: quest.id }
    const id = randomUUID()
    const results = await Promise.all(
      [id, id].map((key) =>
        completeQuest(database, access, command, syncedAt, key, dueAt),
      ),
    )
    for (const r of results)
      expect(r.progression).toMatchObject({ totalXp: 85, xpDelta: 35 })
    await expect(
      completeQuest(database, access, command, syncedAt, randomUUID(), dueAt),
    ).rejects.toMatchObject({ code: "CONFLICT" })
    const rows = await database
      .select()
      .from(xpLedger)
      .where(eq(xpLedger.questId, quest.id))
    expect(rows).toHaveLength(2)
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          penaltyReversedAt: syncedAt,
          xpDelta: -35,
          earnedForLocalDate: "2026-08-08",
        }),
        expect.objectContaining({
          xpDelta: 35,
          earnedForLocalDate: "2026-08-08",
        }),
      ]),
    )
  })

  it.each([
    {
      balance: 150,
      priorities: ["critical", "critical", "critical"] as const,
      expected: 150,
      lost: 35,
    },
    {
      balance: 75,
      priorities: ["high", "medium", "medium"] as const,
      expected: 75,
      lost: 35,
    },
    {
      balance: 70,
      priorities: ["high", "high"] as const,
      expected: 70,
      lost: 35,
    },
    { balance: 50, priorities: ["critical"] as const, expected: 70, lost: 15 },
  ])(
    "refunds only the excess charged on the remaining miss with $balance starting XP",
    async ({ balance, expected, lost, priorities }) => {
      const date = "2026-08-08"
      const now = new Date("2026-08-09T01:00Z")
      for (const priority of priorities) {
        const earned = await createSeasonedQuest(
          database,
          access,
          questCommand(priority),
        )
        await completeQuest(
          database,
          access,
          { expectedVersion: 1, questId: earned.id },
          new Date("2026-08-07T10:00Z"),
        )
      }
      const dueAt = new Date("2026-08-08T12:00Z")
      const first = await createSeasonedQuest(
        database,
        access,
        questCommand("high", { dueAt }),
      )
      await createSeasonedQuest(
        database,
        access,
        questCommand("high", { dueAt: new Date("2026-08-08T13:00Z") }),
      )
      expect(await failOverdueQuests(database, access, now)).toEqual({
        failed: 2,
        xpLost: Math.min(balance, 75),
      })
      const command = { expectedVersion: 1, questId: first.id }
      const mutation = randomUUID()
      const sync = () =>
        completeQuest(database, access, command, now, mutation, dueAt)
      const [done, replayed] = await Promise.all([sync(), sync()])
      expect(done.progression).toMatchObject({ totalXp: expected, xpDelta: 35 })
      expect(replayed).toEqual(done)
      expect(await getDailyXpSummary(access, date, database)).toEqual({
        earned: 35,
        lost,
        net: 35 - lost,
      })
      const dashboard = await getProgressionDashboard(access, {
        database,
        now,
        timezone: "UTC",
      })
      expect(dashboard.totalXp).toBe(expected)
      expect(
        dashboard.history
          .filter((row) => row.reason === "quest_failure_penalty")
          .map((row) => row.xpDelta),
      ).toEqual([-lost])
      expect(dashboard.weekDays.find((day) => day.date === date)?.xp).toBe(
        35 - lost,
      )
      const reopened = await reopenQuest(
        database,
        access,
        { expectedVersion: done.version, questId: first.id },
        now,
      )
      expect(reopened.progression?.totalXp).toBe(expected - 35)
    },
  )

  it("recalculates multiple refunds without changing the reward tiers, original debits or a different day", async () => {
    const date = "2026-08-08"
    for (let i = 0; i < 4; i++) {
      const q = await createSeasonedQuest(database, access, questCommand())
      await completeQuest(
        database,
        access,
        { questId: q.id, expectedVersion: 1 },
        new Date(date + "T09:00Z"),
      )
    }
    const misses = []
    for (const hour of [12, 13, 14]) {
      const dueAt = new Date(date + "T" + hour + ":00Z")
      const q = await createSeasonedQuest(
        database,
        access,
        questCommand("high", { dueAt }),
      )
      misses.push({ questId: q.id, expectedVersion: q.version, dueAt })
    }
    await createSeasonedQuest(
      database,
      access,
      questCommand("high", { dueAt: new Date("2026-08-09T00:05Z") }),
    )
    const now = new Date("2026-08-09T01:00Z")
    expect(await failOverdueQuests(database, access, now)).toEqual({
      failed: 4,
      xpLost: 155,
    })
    for (const [index, totalXp, xpDelta] of [
      [1, 108, 18],
      [0, 165, 17],
    ] as const) {
      const miss = misses[index]!
      const done = await completeQuest(
        database,
        access,
        miss,
        now,
        randomUUID(),
        miss.dueAt,
      )
      expect(done.progression).toMatchObject({ totalXp, xpDelta })
    }
    const [last] = await database
      .select()
      .from(xpLedger)
      .where(eq(xpLedger.questId, misses[2]!.questId))
    expect(last).toMatchObject({
      xpDelta: -45,
      penaltyRefund: 10,
      penaltyReversedAt: null,
    })
    expect(await getDailyXpSummary(access, date, database)).toEqual({
      earned: 235,
      lost: 35,
      net: 200,
    })
    expect(await getDailyXpSummary(access, "2026-08-09", database)).toEqual({
      earned: 0,
      lost: 35,
      net: -35,
    })
  })

  it("settles a concurrent sweep and offline completion once without duplicating recurrence", async () => {
    const { processOverdueQuests } =
      await import("@/features/quests/processing/overdue-processor")
    const dueAt = new Date("2026-08-08T18:00Z")
    const q = await createSeasonedQuest(
      database,
      access,
      questCommand("high", { dueAt, recurrenceRule: "RRULE:FREQ=DAILY" }),
    )
    const now = new Date("2026-08-08T19:00Z")
    const [done] = await Promise.all([
      completeQuest(
        database,
        access,
        { questId: q.id, expectedVersion: 1 },
        now,
        randomUUID(),
        dueAt,
      ),
      processOverdueQuests(database, { now }),
    ])
    expect(done.progression).toMatchObject({ xpDelta: 35, totalXp: 35 })
    expect(await database.select().from(tasks)).toHaveLength(2)
    expect(await database.select().from(xpLedger)).toHaveLength(1)
  })

  it("accepts a queued completion following its exact offline edit, but rejects a newer conflicting change", async () => {
    const quest = await createSeasonedQuest(database, access, questCommand())
    const editId = randomUUID()
    const edit = await classifyQuest(
      database,
      access,
      { questId: quest.id, expectedVersion: quest.version, priority: "high" },
      editId,
    )
    const recordedAt = new Date("2026-08-08T12:00Z")
    const syncedAt = new Date("2026-08-08T13:00Z")
    await expect(
      completeQuest(
        database,
        access,
        { questId: quest.id, expectedVersion: quest.version },
        syncedAt,
        randomUUID(),
        recordedAt,
      ),
    ).rejects.toMatchObject({ code: "CONFLICT" })
    const result = await completeQuest(
      database,
      access,
      {
        questId: quest.id,
        expectedVersion: edit.version,
        previousMutationId: editId,
      },
      syncedAt,
      randomUUID(),
      recordedAt,
    )
    expect(result.progression?.xpDelta).toBe(35)
  })

  it("checks an offline creation against its original timestamp and the server replay window", async () => {
    const createdAt = new Date("2026-08-08T10:00:00Z")
    const syncedAt = new Date("2026-08-08T12:00:00Z")
    const id = randomUUID()
    const q = await createQuest(
      database,
      access,
      questCommand("high"),
      id,
      id,
      createdAt,
    )
    const done = await completeQuest(
      database,
      access,
      { questId: q.id, expectedVersion: q.version },
      syncedAt,
      randomUUID(),
      new Date("2026-08-08T11:00Z"),
    )
    expect(done.progression?.xpDelta).toBe(35)
  })
  it("awards one auditable XP entry when an offline completion is replayed", async () => {
    const quest = await createSeasonedQuest(database, access, questCommand())
    const mutationId = randomUUID()
    const completedAt = new Date("2026-08-08T12:00:00.000Z")
    const completed = await completeQuest(
      database,
      access,
      { expectedVersion: quest.version, questId: quest.id },
      completedAt,
      mutationId,
      completedAt,
    )
    expect(completed.progression).toMatchObject({
      rank: "E",
      totalXp: 50,
      xpDelta: 50,
    })

    const replayed = await completeQuest(
      database,
      access,
      { expectedVersion: quest.version, questId: quest.id },
      completedAt,
      mutationId,
      completedAt,
    )
    expect(replayed).toMatchObject({ id: quest.id, version: completed.version })

    const [ledgerCount, eventCount, projection] = await Promise.all([
      database.select({ value: count() }).from(xpLedger),
      database.select({ value: count() }).from(activityEvents),
      database
        .select()
        .from(userProgression)
        .where(eq(userProgression.userId, access.userId)),
    ])
    expect(ledgerCount[0]?.value).toBe(1)
    expect(eventCount[0]?.value).toBe(1)
    expect(projection[0]).toMatchObject({ experiencePoints: 50 })
  })

  it("reverses on reopen, re-awards on a later clear, and rejects stale replay", async () => {
    const quest = await createSeasonedQuest(
      database,
      access,
      questCommand("high"),
    )
    const completed = await completeQuest(
      database,
      access,
      { expectedVersion: quest.version, questId: quest.id },
      new Date("2026-08-08T12:00:00.000Z"),
    )
    const reopened = await reopenQuest(
      database,
      access,
      { expectedVersion: completed.version, questId: quest.id },
      new Date("2026-08-08T13:00:00.000Z"),
    )
    expect(reopened.progression).toMatchObject({ totalXp: 0, xpDelta: -35 })

    await expect(
      reopenQuest(database, access, {
        expectedVersion: completed.version,
        questId: quest.id,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" })

    const recompleted = await completeQuest(
      database,
      access,
      { expectedVersion: reopened.version, questId: quest.id },
      new Date("2026-08-09T12:00:00.000Z"),
    )
    expect(recompleted.progression).toMatchObject({ totalXp: 35, xpDelta: 35 })

    const ledger = await database
      .select({ delta: xpLedger.xpDelta })
      .from(xpLedger)
      .orderBy(xpLedger.createdAt)
    expect(ledger.map(({ delta }) => delta)).toEqual([35, -35, 35])
  })

  it("reverses completed deletion, restores it once, and ignores open deletion", async () => {
    const completedQuest = await createSeasonedQuest(
      database,
      access,
      questCommand(),
    )
    const completed = await completeQuest(
      database,
      access,
      { expectedVersion: completedQuest.version, questId: completedQuest.id },
      new Date("2026-08-08T12:00:00.000Z"),
    )
    const deleted = await softDeleteQuest(
      database,
      access,
      { expectedVersion: completed.version, questId: completed.id },
      new Date("2026-08-08T14:00:00.000Z"),
    )
    expect(deleted.progression).toMatchObject({ totalXp: 0, xpDelta: -50 })

    const restored = await restoreQuest(
      database,
      access,
      { expectedVersion: deleted.version, questId: deleted.id },
      new Date("2026-08-08T15:00:00.000Z"),
    )
    expect(restored.progression).toMatchObject({ totalXp: 50, xpDelta: 50 })

    const openQuest = await createSeasonedQuest(
      database,
      access,
      questCommand("high"),
    )
    const openDeleted = await softDeleteQuest(database, access, {
      expectedVersion: openQuest.version,
      questId: openQuest.id,
    })
    expect(openDeleted.progression).toMatchObject({ totalXp: 50, xpDelta: 0 })

    const dashboard = await getProgressionDashboard(access, {
      database,
      now: new Date("2026-08-08T18:00:00.000Z"),
    })
    expect(dashboard).toMatchObject({
      currentStreak: 1,
      daily: { xp: 50 },
      totalXp: 50,
      weekly: { xp: 50 },
    })
    expect(dashboard.history.map(({ xpDelta }) => xpDelta)).toEqual([
      50, -50, 50,
    ])
  })

  it("undoes and restores a completion after a penalty spent its XP", async () => {
    const now = new Date("2026-08-08T13:00:00.000Z")
    const earned = await createSeasonedQuest(database, access, questCommand())
    const done = await completeQuest(
      database,
      access,
      { questId: earned.id, expectedVersion: earned.version },
      new Date("2026-08-08T11:00:00.000Z"),
    )
    await createSeasonedQuest(
      database,
      access,
      questCommand("critical", {
        dueAt: new Date("2026-08-08T12:00:00.000Z"),
        title: "Missed fifty",
      }),
    )
    expect(await failOverdueQuests(database, access, now)).toEqual({
      failed: 1,
      xpLost: 50,
    })
    const dashboard = await getProgressionDashboard(access, { database, now })
    expect(dashboard.currentStreak).toBe(1)
    expect(dashboard.weekDays).toContainEqual({
      date: "2026-08-08",
      keptStreak: true,
      xp: 0,
    })

    const deleted = await softDeleteQuest(
      database,
      access,
      { questId: done.id, expectedVersion: done.version },
      now,
    )
    expect(deleted.progression).toMatchObject({
      currentStreak: 0,
      totalXp: 0,
      xpDelta: 0,
    })
    const restored = await restoreQuest(
      database,
      access,
      { questId: deleted.id, expectedVersion: deleted.version },
      now,
    )
    expect(restored.progression).toMatchObject({
      currentStreak: 1,
      totalXp: 0,
      xpDelta: 0,
    })
    const reopened = await reopenQuest(
      database,
      access,
      { questId: restored.id, expectedVersion: restored.version },
      now,
    )
    expect(reopened.progression).toMatchObject({
      currentStreak: 0,
      totalXp: 0,
      xpDelta: 0,
    })
  })

  it("uses scheduled task points as goals while misses reduce earned points", async () => {
    const dueAt = new Date("2026-08-08T10:00:00.000Z")
    const completedQuest = await createSeasonedQuest(
      database,
      access,
      questCommand("critical", { dueAt, title: "Completed fifty" }),
    )
    await completeQuest(
      database,
      access,
      { expectedVersion: completedQuest.version, questId: completedQuest.id },
      new Date("2026-08-08T09:00:00.000Z"),
    )
    const missedQuest = await createSeasonedQuest(
      database,
      access,
      questCommand("high", { dueAt, title: "Missed thirty-five" }),
    )

    await expect(
      failOverdueQuests(database, access, new Date("2026-08-08T11:00:00.000Z")),
    ).resolves.toEqual({ failed: 1, xpLost: 35 })

    const unneededQuest = await createSeasonedQuest(
      database,
      access,
      questCommand("high", { dueAt, title: "No longer needed" }),
    )

    const beforeCancellation = await getProgressionDashboard(access, {
      database,
      now: new Date("2026-08-08T11:00:00.000Z"),
    })
    expect(beforeCancellation).toMatchObject({
      daily: { goal: 120, percent: 12, xp: 15 },
      weekly: { goal: 120, percent: 12, xp: 15 },
    })

    const cancelled = await softDeleteQuest(database, access, {
      expectedVersion: unneededQuest.version,
      questId: unneededQuest.id,
    })
    expect(cancelled.progression).toMatchObject({ totalXp: 15, xpDelta: 0 })

    const afterCancellation = await getProgressionDashboard(access, {
      database,
      now: new Date("2026-08-08T11:00:00.000Z"),
    })
    expect(afterCancellation).toMatchObject({
      daily: { goal: 85, percent: 17, xp: 15 },
      weekly: { goal: 85, percent: 17, xp: 15 },
    })

    await softDeleteQuest(database, access, {
      expectedVersion: missedQuest.version + 1,
      questId: missedQuest.id,
    })
    const afterTrash = await getProgressionDashboard(access, {
      database,
      now: new Date("2026-08-08T11:00:00.000Z"),
    })
    expect(afterTrash).toMatchObject({
      daily: { goal: 85, percent: 17, xp: 15 },
      weekly: { goal: 85, percent: 17, xp: 15 },
    })
  })

  it("counts an immediate completion for both streak and points", async () => {
    const quest = await createQuest(database, access, questCommand())
    const now = new Date()
    const completed = await completeQuest(
      database,
      access,
      { expectedVersion: quest.version, questId: quest.id },
      now,
    )

    expect(completed.progression).toMatchObject({
      currentStreak: 1,
      streakIncreased: true,
      totalXp: 50,
      xpDelta: 50,
    })
    const options = { database, now, timezone: "UTC" }
    expect(await getCurrentCompletionStreak(access, options)).toBe(1)
    const dashboard = await getProgressionDashboard(access, options)
    expect(dashboard).toMatchObject({ currentStreak: 1, bestStreak: 1 })
    expect(dashboard.weekDays).toContainEqual({
      date: dashboard.today,
      keptStreak: true,
      xp: 50,
    })
    const deleted = await softDeleteQuest(
      database,
      access,
      {
        expectedVersion: completed.version,
        questId: quest.id,
      },
      now,
    )
    expect(deleted.progression?.currentStreak).toBe(0)
    const restored = await restoreQuest(
      database,
      access,
      {
        expectedVersion: deleted.version,
        questId: quest.id,
      },
      now,
    )
    expect(restored.progression?.currentStreak).toBe(1)
    const reopened = await reopenQuest(
      database,
      access,
      {
        expectedVersion: restored.version,
        questId: quest.id,
      },
      now,
    )
    expect(reopened.progression?.currentStreak).toBe(0)
    expect(await getCurrentCompletionStreak(access, options)).toBe(0)
    expect(reopened.progression?.totalXp).toBe(0)
    expect(await database.select().from(xpLedger)).toHaveLength(4)
  })

  it("counts each local day once across quick and earlier completions", async () => {
    const now = new Date()
    const yesterday = new Date(now.getTime() - 86_400_000)
    const first = await createSeasonedQuest(database, access, questCommand())
    await completeQuest(
      database,
      access,
      { expectedVersion: first.version, questId: first.id },
      yesterday,
    )
    const quick = await createQuest(database, access, questCommand("high"))
    const earned = await completeQuest(
      database,
      access,
      { expectedVersion: quick.version, questId: quick.id },
      now,
    )
    expect(earned.progression).toMatchObject({
      currentStreak: 2,
      streakIncreased: true,
      xpDelta: 35,
    })
    const later = await createSeasonedQuest(database, access, questCommand())
    const sameDay = await completeQuest(
      database,
      access,
      { expectedVersion: later.version, questId: later.id },
      now,
    )
    expect(sameDay.progression).toMatchObject({
      currentStreak: 2,
      streakIncreased: false,
      xpDelta: 50,
    })
    const undone = await reopenQuest(
      database,
      access,
      { expectedVersion: sameDay.version, questId: later.id },
      now,
    )
    expect(undone.progression?.currentStreak).toBe(2)
  })

  it("keeps the original local completion day for quick tasks across midnight and offline retries", async () => {
    const timezone = "Asia/Calcutta"
    await database
      .update(userSettings)
      .set({ timezone })
      .where(eq(userSettings.userId, access.userId))
    const now = new Date("2026-08-08T18:31:00Z")
    const quest = await createQuest(database, access, questCommand())
    await database
      .update(tasks)
      .set({ createdAt: new Date(now.getTime() - 5000) })
      .where(eq(tasks.id, quest.id))
    const command = { questId: quest.id, expectedVersion: quest.version }
    const mutationId = randomUUID()
    const done = await completeQuest(database, access, command, now, mutationId)
    expect(done.progression).toMatchObject({
      currentStreak: 1,
      streakIncreased: true,
      xpDelta: 0,
    })
    const replay = await completeQuest(
      database,
      access,
      command,
      now,
      mutationId,
    )
    expect(replay.progression).toEqual(done.progression)
    const dashboard = await getProgressionDashboard(access, {
      database,
      now,
      timezone,
    })
    expect(dashboard.weekDays).toContainEqual({
      date: "2026-08-09",
      keptStreak: true,
      xp: 0,
    })
    expect(dashboard.completedToday).toBe(1)
    expect(dashboard.history).toMatchObject([
      { questId: quest.id, xpDelta: 0, reason: "quest_completion" },
    ])
    expect(
      await getCurrentCompletionStreak(
        { ...access, userId: randomUUID() },
        { database, now, timezone },
      ),
    ).toBe(0)
  })

  it("keeps the same rate through undo, redo, deletion and restoration", async () => {
    const now = new Date("2026-08-08T12:00:00Z")
    for (let i = 0; i < 4; i++) {
      const task = await createSeasonedQuest(database, access, questCommand())
      await completeQuest(
        database,
        access,
        { questId: task.id, expectedVersion: 1 },
        now,
      )
    }
    const task = await createSeasonedQuest(
      database,
      access,
      questCommand("high"),
    )
    const id = task.id
    const command = (version: number) => ({
      questId: id,
      expectedVersion: version,
    })
    const done = await completeQuest(database, access, command(1), now)
    expect(done.progression?.xpDelta).toBe(18)
    const reopened = await reopenQuest(
      database,
      access,
      command(done.version),
      now,
    )
    expect(reopened.progression?.totalXp).toBe(200)
    const redo = await completeQuest(
      database,
      access,
      command(reopened.version),
      now,
    )
    expect(redo.progression?.totalXp).toBe(218)
    const deleted = await softDeleteQuest(
      database,
      access,
      command(redo.version),
      now,
    )
    const restored = await restoreQuest(
      database,
      access,
      command(deleted.version),
      now,
    )
    expect(restored.progression?.totalXp).toBe(218)
    const last = await createSeasonedQuest(
      database,
      access,
      questCommand("high"),
    )
    const result = await completeQuest(
      database,
      access,
      { questId: last.id, expectedVersion: 1 },
      now,
    )
    expect(result.progression?.totalXp).toBe(235)
    const dashboard = await getProgressionDashboard(access, {
      database,
      now,
      historyDate: "2026-08-08",
      timezone: "UTC",
    })
    expect(dashboard.completedToday).toBe(6)
    expect(dashboard.daily).toEqual({ xp: 235, goal: 235, percent: 100 })
  })

  it("rewards a busy day across both thresholds and resets at midnight", async () => {
    const completedAt = new Date("2026-08-08T12:00:00.000Z")
    const deltas: number[] = []
    for (let index = 0; index < 10; index += 1) {
      const quest = await createSeasonedQuest(
        database,
        access,
        questCommand("critical", { title: `Busy day ${index}` }),
      )
      const completed = await completeQuest(
        database,
        access,
        { expectedVersion: quest.version, questId: quest.id },
        completedAt,
      )
      deltas.push(completed.progression?.xpDelta ?? -1)
    }

    expect(deltas).toEqual([50, 50, 50, 50, 25, 25, 25, 25, 10, 10])
    const [projection] = await database
      .select()
      .from(userProgression)
      .where(eq(userProgression.userId, access.userId))
    expect(projection?.experiencePoints).toBe(320)
    const dashboard = await getProgressionDashboard(access, {
      database,
      now: completedAt,
      timezone: "UTC",
    })
    expect(dashboard.completedToday).toBe(10)
    expect(dashboard.daily).toEqual({ xp: 320, goal: 320, percent: 100 })
    const next = await createSeasonedQuest(database, access, questCommand())
    const done = await completeQuest(
      database,
      access,
      { questId: next.id, expectedVersion: 1 },
      new Date("2026-08-09T00:00:00Z"),
    )
    expect(done.progression?.xpDelta).toBe(50)
    expect(
      (
        await getProgressionDashboard(access, {
          database,
          now: completedAt,
          timezone: "UTC",
        })
      ).weekly.goal,
    ).toBe(370)
  })
})
