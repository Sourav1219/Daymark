// @vitest-environment node

import { randomUUID } from "node:crypto"

import { eq, sql, count } from "drizzle-orm"
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest"

import { createDatabase, type Database } from "@/db/client"
import {
  xpLedger,
  gates,
  inAppNotifications,
  labels,
  questLabels,
  reminderDeliveries,
  reminders,
  tasks,
  userSettings,
  users,
  workspaces,
} from "@/db/schema"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import {
  completeQuest,
  createQuest,
  editQuest,
  failOverdueQuests,
  emptyTrash,
  permanentlyDeleteQuest,
  resumePendingSchedules,
  softDeleteQuest,
} from "@/features/quests/mutations/quest-mutation-service"
import { processOverdueQuests } from "@/features/quests/processing/overdue-processor"
import { readTrashSnapshot } from "@/features/quests/repositories/quest-repository"
import { getQuestList } from "@/features/quests/queries/quest-query-service"
import { createQuestSchema } from "@/features/quests/validation/quest-validation"
import {
  ReminderProviderError,
  type ReminderDeliveryProvider,
} from "@/features/reminders/delivery/reminder-delivery-provider"
import {
  cancelReminder,
  markNotificationRead,
  createReminder,
  updateReminder,
} from "@/features/reminders/mutations/reminder-mutation-service"
import {
  updateEmailReminderConsent,
  updateUserTimezone,
} from "@/features/reminders/mutations/user-settings-service"
import { processDueReminders } from "@/features/reminders/processing/reminder-processor"
import { confirmUserTimezoneRecord } from "@/features/reminders/repositories/user-settings-repository"
import {
  getReminderInbox,
  getReminderList,
} from "@/features/reminders/queries/reminder-query-service"
import { getUserSettings } from "@/features/reminders/queries/user-settings-query-service"
import { provisionPersonalWorkspace } from "@/features/workspaces/application/provision-personal-workspace"
import { findWorkspaceAccess } from "@/features/workspaces/infrastructure/workspace-access-repository"
import { clearReminderFixtures } from "@/test/clear-reminder-fixtures"

const testDatabaseUrl = process.env.TEST_DATABASE_URL
const integrationDescribe = testDatabaseUrl
  ? describe.sequential
  : describe.skip

type Fixture = Readonly<{
  first: AccessContext
  second: AccessContext
}>

async function seedUser(database: Database, label: string) {
  const userId = randomUUID()
  await database.insert(users).values({
    email: `${label}-${userId}@example.com`,
    id: userId,
    name: `${label} Reminder User`,
  })
  const workspaceId = await provisionPersonalWorkspace(database, {
    id: userId,
    name: `${label} Reminder User`,
  })
  const access = await findWorkspaceAccess(database, { userId, workspaceId })
  if (!access) throw new Error("Expected reminder fixture access")
  return access
}

function questCommand(overrides: Record<string, unknown> = {}) {
  return createQuestSchema.parse({
    description: "Reminder integration Quest",
    dueAt: new Date("2026-08-10T09:00:00.000Z"),
    priority: "medium",
    startAt: null,
    title: "Reminder Quest",
    ...overrides,
  })
}

integrationDescribe("recurring Quest and reminder subsystem", () => {
  let database: Database
  let fixture: Fixture

  beforeAll(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-03-01T00:00:00.000Z"))
    if (!testDatabaseUrl) {
      throw new Error("TEST_DATABASE_URL is required for integration tests")
    }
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
    fixture = {
      first: await seedUser(database, "first"),
      second: await seedUser(database, "second"),
    }
  })

  afterAll(async () => {
    vi.useRealTimers()
    if (database) await database.$client.end({ timeout: 2 })
  })

  async function fillTasks(n: number) {
    const { userId, workspaceId } = fixture.first
    await database.execute(
      sql`insert into tasks(workspace_id,created_by_user_id,title) select ${workspaceId}::uuid,${userId}::uuid,'quota filler' from generate_series(1,${n}::integer)`,
    )
  }
  const repeating = () =>
    createQuest(
      database,
      fixture.first,
      questCommand({ recurrenceRule: "RRULE:FREQ=DAILY" }),
    )
  const retry = () => resumePendingSchedules(database, Date.now() + 5000)
  const taskCount = async () =>
    (await database.select({ n: count() }).from(tasks))[0]?.n

  it.each([
    ["2026-08-14T07:00Z", "2026-08-14T09:00Z"],
    ["2026-08-14T10:00Z", "2026-08-15T09:00Z"],
  ])(
    "resumes a full workspace at %s without charging for unavailable days",
    async (time, expected) => {
      const quest = await repeating()
      await database
        .update(tasks)
        .set({ createdAt: new Date("2026-02-01T00:00Z") })
        .where(eq(tasks.id, quest.id))
      await createReminder(database, fixture.first, {
        channel: "in_app",
        questId: quest.id,
        remindAt: new Date("2026-08-10T08:00Z"),
        timezone: "UTC",
      })
      await fillTasks(9999)
      const done = await completeQuest(
        database,
        fixture.first,
        { questId: quest.id, expectedVersion: 1 },
        new Date("2026-08-10T07:00Z"),
      )
      expect(done.progression?.xpDelta).toBe(20)
      await database.execute(
        sql`delete from tasks where id=(select id from tasks where title='quota filler' limit 1)`,
      )
      const now = new Date(time)
      for (let i = 0; i < 2; i++)
        expect(await processOverdueQuests(database, { now })).toMatchObject({
          failed: 0,
          xpLost: 0,
          schedulingPending: false,
        })
      const next = await database
        .select()
        .from(tasks)
        .where(eq(tasks.recurrenceSequence, 1))
      expect(next).toHaveLength(1)
      expect(next[0]).toMatchObject({
        dueAt: new Date(expected),
        status: "open",
      })
      const scheduled = await database
        .select()
        .from(reminders)
        .where(eq(reminders.questId, next[0]!.id))
      expect(scheduled).toHaveLength(1)
      expect(scheduled[0]?.remindAt).toEqual(
        new Date(new Date(expected).getTime() - 3600000),
      )
      expect(await database.select().from(xpLedger)).toMatchObject([
        { xpDelta: 20 },
      ])
    },
    20000,
  )

  it.each(["permanent deletion", "emptying Trash"])(
    "resumes immediately on %s before the next daily sweep",
    async (operation) => {
      const quest = await repeating()
      const other = await createQuest(database, fixture.first, questCommand())
      await fillTasks(9998)
      await completeQuest(
        database,
        fixture.first,
        { questId: quest.id, expectedVersion: 1 },
        new Date("2026-08-10T07:00Z"),
      )
      const previous = new Date()
      vi.setSystemTime(new Date("2026-08-14T07:00Z"))
      try {
        const trashed = await softDeleteQuest(database, fixture.first, {
          questId: other.id,
          expectedVersion: 1,
        })
        if (operation === "permanent deletion") {
          await permanentlyDeleteQuest(database, fixture.first, {
            questId: other.id,
            expectedVersion: trashed.version,
          })
        } else {
          const snapshot = await readTrashSnapshot(
            database,
            fixture.first,
            new Date(),
          )
          await emptyTrash(database, fixture.first, snapshot.revision)
        }
      } finally {
        vi.setSystemTime(previous)
      }
      const next = await database
        .select()
        .from(tasks)
        .where(eq(tasks.recurrenceSequence, 1))
      expect(next).toMatchObject([
        { dueAt: new Date("2026-08-14T09:00Z"), status: "open" },
      ])
    },
    20000,
  )

  it("retires an exhausted finite series instead of creating a past task or retrying forever", async () => {
    const quest = await createQuest(
      database,
      fixture.first,
      questCommand({ recurrenceRule: "RRULE:FREQ=DAILY;COUNT=3" }),
    )
    await fillTasks(9999)
    await completeQuest(
      database,
      fixture.first,
      { questId: quest.id, expectedVersion: 1 },
      new Date("2026-08-10T07:00Z"),
    )
    await database.execute(
      sql`delete from tasks where id=(select id from tasks where title='quota filler' limit 1)`,
    )
    expect(
      await processOverdueQuests(database, {
        now: new Date("2026-08-14T07:00Z"),
      }),
    ).toMatchObject({ failed: 0, schedulingPending: false })
    expect(await taskCount()).toBe(9999)
    const [original] = await database
      .select()
      .from(tasks)
      .where(eq(tasks.id, quest.id))
    expect(original).toMatchObject({
      pendingSchedule: null,
      status: "completed",
    })
  }, 20000)

  it("serializes two completions at 9999 tasks and resumes the blocked occurrence exactly once", async () => {
    const a = await repeating(),
      b = await repeating()
    await fillTasks(9997)
    await database
      .update(tasks)
      .set({ createdAt: new Date("2026-02-01T00:00Z") })
      .where(eq(tasks.recurrenceSequence, 0))
    const replay = randomUUID()
    const complete = (q: typeof a) =>
      completeQuest(
        database,
        fixture.first,
        { expectedVersion: q.version, questId: q.id },
        new Date(),
        q === a ? replay : randomUUID(),
        new Date(),
      )
    const done = await Promise.all([complete(a), complete(b)])
    expect(done).toHaveLength(2)
    for (const result of done)
      expect(result.progression?.xpDelta).toBeGreaterThan(0)
    expect(await taskCount()).toBe(10000)
    expect(await retry()).toBe(true)
    await complete(a)
    await database.execute(
      sql`delete from tasks where id=(select id from tasks where title='quota filler' limit 1)`,
    )
    await Promise.all([retry(), retry()])
    expect(await retry()).toBe(false)
    expect(await taskCount()).toBe(10000)
    const successors = await database
      .select()
      .from(tasks)
      .where(eq(tasks.recurrenceSequence, 1))
    expect(successors).toHaveLength(2)
  }, 20000)

  it("cancels a blocked series on deletion without undoing its completion", async () => {
    const q = await repeating()
    await fillTasks(9999)
    const done = await completeQuest(database, fixture.first, {
      expectedVersion: q.version,
      questId: q.id,
    })
    expect(await retry()).toBe(true)
    await softDeleteQuest(database, fixture.first, {
      expectedVersion: done.version,
      questId: q.id,
    })
    expect(await retry()).toBe(false)
    expect(await taskCount()).toBe(10000)
  }, 20000)

  it("preserves a missed successor across a full workspace and withdraws it when recurrence is removed", async () => {
    const q = await repeating()
    await fillTasks(9999)
    const now = new Date("2026-08-10T10:00Z")
    expect(await failOverdueQuests(database, fixture.first, now)).toMatchObject(
      { failed: 1 },
    )
    expect(await retry()).toBe(true)
    await editQuest(database, fixture.first, {
      ...questCommand(),
      questId: q.id,
      expectedVersion: q.version + 1,
    })
    expect(await retry()).toBe(false)
    expect(await taskCount()).toBe(10000)
  }, 20000)

  it("keeps blocked reminder intent when no slots remain, then clones once", async () => {
    const q = await repeating()
    const filler = await createQuest(database, fixture.first, questCommand())
    const { workspaceId, userId } = fixture.first
    await database.execute(sql`insert into reminders(workspace_id,user_id,quest_id,channel,remind_at,next_attempt_at,timezone,idempotency_key)
     select ${workspaceId}::uuid,${userId}::uuid,case when n=1 then ${q.id}::uuid else ${filler.id}::uuid end,'in_app','2026-08-10 08:00:00+00','2026-08-10 08:00:00+00','UTC','seed/'||n from generate_series(1,1000) n`)
    await completeQuest(database, fixture.first, {
      expectedVersion: q.version,
      questId: q.id,
    })
    expect(await retry()).toBe(true)
    await database
      .delete(reminders)
      .where(eq(reminders.idempotencyKey, "seed/2"))
    await Promise.all([retry(), retry()])
    expect(await retry()).toBe(false)
    const [next] = await database
      .select()
      .from(tasks)
      .where(eq(tasks.recurrenceSequence, 1))
    const rows = await database.select().from(reminders)
    expect(rows).toHaveLength(1000)
    expect(rows.filter((r) => r.questId === next?.id)).toHaveLength(1)
  })

  it("persists an IANA timezone with optimistic conflict protection", async () => {
    const current = await getUserSettings(fixture.first, database)
    const updated = await updateUserTimezone(database, fixture.first, {
      expectedVersion: current.version,
      timezone: "America/New_York",
    })

    expect(updated).toMatchObject({ timezone: "America/New_York", version: 2 })
    await expect(
      updateUserTimezone(database, fixture.first, {
        expectedVersion: current.version,
        timezone: "Europe/London",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" })
    const [workspace] = await database
      .select({ timezone: workspaces.timezone })
      .from(workspaces)
      .where(eq(workspaces.id, fixture.first.workspaceId))
    expect(workspace?.timezone).toBe("America/New_York")
    expect(updated.timezoneSetManuallyAt).toBeInstanceOf(Date)
    expect(updated.timezoneConfirmedAt).toBeInstanceOf(Date)

    // Following the device again hands control back to automatic detection.
    const followed = await confirmUserTimezoneRecord(database, fixture.first, {
      expectedVersion: updated.version,
      timezone: "Asia/Kolkata",
    })
    expect(followed).toMatchObject({
      timezone: "Asia/Kolkata",
      timezoneSetManuallyAt: null,
    })
  })

  it("only derives automatic alerts for tasks due in under 30 minutes", async () => {
    const now = new Date("2026-08-15T08:00:00.000Z")
    const urgent = await createQuest(
      database,
      fixture.first,
      questCommand({
        dueAt: new Date("2026-08-15T08:29:59.000Z"),
        title: "Urgent deadline",
      }),
    )
    const completedUrgent = await createQuest(
      database,
      fixture.first,
      questCommand({
        dueAt: new Date("2026-08-15T08:10:00.000Z"),
        title: "Completed urgent task",
      }),
    )
    await completeQuest(
      database,
      fixture.first,
      {
        expectedVersion: completedUrgent.version,
        questId: completedUrgent.id,
      },
      now,
    )
    await createQuest(
      database,
      fixture.first,
      questCommand({
        dueAt: new Date("2026-08-15T07:59:59.000Z"),
        title: "Expired task",
      }),
    )
    await createQuest(
      database,
      fixture.first,
      questCommand({
        dueAt: new Date("2026-08-15T08:30:00.000Z"),
        title: "Boundary deadline",
      }),
    )
    await createQuest(
      database,
      fixture.first,
      questCommand({
        dueAt: new Date("2026-08-15T09:00:00.000Z"),
        title: "Later deadline",
      }),
    )

    const inbox = await getReminderInbox(fixture.first, { database, now })

    expect(inbox.dueSoonQuests).toEqual([
      expect.objectContaining({ id: urgent.id, title: "Urgent deadline" }),
    ])
    expect(inbox).not.toHaveProperty("notifications")
    expect(inbox.refreshAt).toBe(now.getTime() + 1)
  })

  it.each(["in_app", "email"] as const)(
    "checks the task deadline when creating and editing reminders (%s)",
    async (channel) => {
      const dueAt = new Date("2026-08-10T09:00Z")
      const quest = await createQuest(
        database,
        fixture.first,
        questCommand({ dueAt }),
      )
      const input = { channel, questId: quest.id, timezone: "UTC" }
      const late = new Date(dueAt.getTime() + 1)
      const error = {
        code: "VALIDATION_ERROR",
        message: "Choose a reminder time at or before the task deadline.",
      }
      await expect(
        createReminder(database, fixture.first, { ...input, remindAt: late }),
      ).rejects.toMatchObject(error)
      const created = await createReminder(database, fixture.first, {
        ...input,
        remindAt: new Date(dueAt.getTime() - 1),
      })
      const update = {
        ...input,
        reminderId: created.id,
        expectedVersion: created.version,
      }
      await expect(
        updateReminder(database, fixture.first, { ...update, remindAt: late }),
      ).rejects.toMatchObject(error)
      const saved = await updateReminder(database, fixture.first, {
        ...update,
        remindAt: dueAt,
      })
      expect(saved.version).toBe(created.version + 1)
      expect(await database.select().from(reminders)).toMatchObject([
        { id: created.id, remindAt: dueAt },
      ])
    },
  )

  it("uses the selected task's latest deadline and permits tasks without one", async () => {
    const access = fixture.first
    const free = await createQuest(
      database,
      access,
      questCommand({ dueAt: null }),
    )
    const timed = await createQuest(database, access, questCommand())
    const input = {
      channel: "in_app" as const,
      questId: free.id,
      remindAt: new Date("2026-08-12T09:00Z"),
      timezone: "UTC",
    }
    const created = await createReminder(database, access, input)
    const update = {
      ...input,
      expectedVersion: created.version,
      reminderId: created.id,
      questId: timed.id,
    }
    await expect(
      updateReminder(database, access, update),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" })
    await editQuest(database, access, {
      ...questCommand({ dueAt: input.remindAt }),
      questId: timed.id,
      expectedVersion: timed.version,
    })
    await expect(
      updateReminder(database, access, update),
    ).resolves.toMatchObject({ id: created.id })
    await expect(
      createReminder(database, access, { ...input, questId: timed.id }),
    ).resolves.toMatchObject({ status: "pending" })
  })

  it("creates, version-edits, and idempotently cancels an authorized reminder", async () => {
    const quest = await createQuest(database, fixture.first, questCommand())
    const created = await createReminder(
      database,
      fixture.first,
      {
        channel: "in_app",
        questId: quest.id,
        remindAt: new Date("2026-08-10T08:00:00.000Z"),
        timezone: "UTC",
      },
      new Date("2026-08-09T08:00:00.000Z"),
    )

    await expect(
      updateReminder(
        database,
        fixture.second,
        {
          channel: "email",
          expectedVersion: created.version,
          questId: quest.id,
          remindAt: new Date("2026-08-10T07:30:00.000Z"),
          reminderId: created.id,
          timezone: "UTC",
        },
        new Date("2026-08-09T08:00:00.000Z"),
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" })

    const updated = await updateReminder(
      database,
      fixture.first,
      {
        channel: "email",
        expectedVersion: created.version,
        questId: quest.id,
        remindAt: new Date("2026-08-10T07:30:00.000Z"),
        reminderId: created.id,
        timezone: "UTC",
      },
      new Date("2026-08-09T08:00:00.000Z"),
    )
    const cancelled = await cancelReminder(database, fixture.first, {
      expectedVersion: updated.version,
      reminderId: updated.id,
    })
    const repeated = await cancelReminder(database, fixture.first, {
      expectedVersion: updated.version,
      reminderId: updated.id,
    })

    expect(cancelled.status).toBe("cancelled")
    expect(repeated).toEqual(cancelled)
  })

  it("keeps an overdue reminder through task failure, retention and a later deadline change", async () => {
    const { deleteTerminalRemindersBefore } =
      await import("./repositories/reminder-retention-repository")
    const access = fixture.first
    const task = await createQuest(database, access, questCommand())
    const time = new Date("2026-08-10T08:30Z")
    const input = {
      channel: "email" as const,
      questId: task.id,
      remindAt: time,
      timezone: "UTC",
    }
    const created = await createReminder(database, access, input)
    const now = new Date("2026-08-10T09:01Z")
    const send = vi.fn().mockResolvedValue({ providerMessageId: "fake" })
    await failOverdueQuests(database, access, now)
    expect(
      await processDueReminders(database, { send }, { now }),
    ).toMatchObject({ heldStale: 1, remainingDue: 0, cancelled: 0 })
    expect(
      await deleteTerminalRemindersBefore(database, new Date("2027-01-01")),
    ).toMatchObject({ reminders: 0 })
    await database
      .update(tasks)
      .set({ status: "open", dueAt: new Date("2026-08-11T12:00Z") })
      .where(eq(tasks.id, task.id))
    expect(
      await processDueReminders(database, { send }, { now }),
    ).toMatchObject({ heldStale: 1, processed: 0 })
    expect(send).not.toHaveBeenCalled()
    const [held] = await getReminderList(access, database)
    expect(held).toMatchObject({ id: created.id, held: true, attemptCount: 0 })
    const later = new Date("2026-08-10T11:00Z")
    await updateReminder(
      database,
      access,
      {
        ...input,
        reminderId: created.id,
        expectedVersion: held!.version,
        remindAt: later,
      },
      now,
    )
    expect(
      await processDueReminders(database, { send }, { now: later }),
    ).toMatchObject({ delivered: 1, heldStale: 0 })
    expect(send).toHaveBeenCalledTimes(1)
  })

  it("holds old reminders without blocking fresh ones at quota and checks capacity on reschedule", async () => {
    const access = fixture.first
    const task = await createQuest(
      database,
      access,
      questCommand({ dueAt: null }),
    )
    const now = new Date("2026-08-10T12:00Z")
    await database.execute(sql`insert into reminders(workspace_id,user_id,quest_id,channel,remind_at,next_attempt_at,timezone,idempotency_key)
      select ${access.workspaceId}::uuid,${access.userId}::uuid,${task.id}::uuid,'in_app',due,due,'UTC','hold/'||i from (
      select i,case when i=1 then '2026-08-09 11:59+00'::timestamptz else '2026-08-20 12:00+00'::timestamptz end due from generate_series(1,1000) i) t`)
    const send = vi.fn()
    expect(
      await processDueReminders(database, { send }, { now }),
    ).toMatchObject({ heldStale: 1, delivered: 0 })
    const later = new Date("2026-08-10T12:15Z")
    const input = {
      channel: "in_app" as const,
      questId: task.id,
      remindAt: later,
      timezone: "UTC",
    }
    await createReminder(database, access, input, now)
    const [old] = await database
      .select()
      .from(reminders)
      .where(eq(reminders.idempotencyKey, "hold/1"))
    await expect(
      updateReminder(
        database,
        access,
        { ...input, reminderId: old!.id, expectedVersion: old!.version },
        now,
      ),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" })
    expect(
      await processDueReminders(database, { send }, { now: later }),
    ).toMatchObject({ heldStale: 1, delivered: 1 })
    expect(await database.select().from(inAppNotifications)).toHaveLength(1)
    expect(send).not.toHaveBeenCalled()
  })

  it("delivers at exactly 24 hours but holds a stale retry until consent is withdrawn", async () => {
    const access = fixture.first
    const task = await createQuest(
      database,
      access,
      questCommand({ dueAt: null }),
    )
    const now = new Date("2026-08-10T12:00Z")
    const boundary = new Date(now.getTime() - 86400000)
    const input = {
      channel: "email" as const,
      questId: task.id,
      remindAt: boundary,
      timezone: "UTC",
    }
    await createReminder(database, access, input)
    const stale = await createReminder(database, access, {
      ...input,
      remindAt: new Date(boundary.getTime() - 1),
    })
    await database
      .update(reminders)
      .set({ attemptCount: 1, status: "retrying" })
      .where(eq(reminders.id, stale.id))
    const send = vi.fn().mockResolvedValue({ providerMessageId: "simulated" })
    const result = await processDueReminders(database, { send }, { now })
    expect(result).toMatchObject({
      heldStale: 1,
      remainingDue: 0,
      delivered: 1,
      retrying: 0,
    })
    expect(send).toHaveBeenCalledTimes(1)
    const [held] = await database
      .select()
      .from(reminders)
      .where(eq(reminders.id, stale.id))
    expect(held).toMatchObject({ heldAt: now, attemptCount: 1 })
    const settings = await getUserSettings(access, database)
    await updateEmailReminderConsent(
      database,
      access,
      { enabled: false, expectedVersion: settings.version },
      now,
    )
    const [cancelled] = await database
      .select()
      .from(reminders)
      .where(eq(reminders.id, stale.id))
    expect(cancelled).toMatchObject({
      heldAt: null,
      status: "cancelled",
      attemptCount: 1,
    })
  })

  it("bounds daily and five-minute runs, holds stale work and recovers abandoned claims once", async () => {
    const { workspaceId, userId } = fixture.first
    const quest = await createQuest(database, fixture.first, questCommand())
    const start = new Date("2026-08-10T08:00Z")
    const schedule = [-86400001, -86399000, -600000, 0, 0, 300000, 600000]
    await database.insert(reminders).values(
      schedule.map((delta, i) => {
        const at = new Date(start.getTime() + delta)
        return {
          workspaceId,
          userId,
          questId: quest.id,
          remindAt: at,
          nextAttemptAt: at,
          timezone: "UTC",
          idempotencyKey: `interval/${i}`,
          channel: "email" as const,
          ...(i === 2
            ? { status: "processing" as const, processingStartedAt: at }
            : {}),
        }
      }),
    )
    const send = vi.fn().mockResolvedValue({ providerMessageId: "fake" })
    const run = (minutes: number, batchSize = 2) =>
      processDueReminders(
        database,
        { send },
        { now: new Date(start.getTime() + minutes * 60000), batchSize },
      )
    expect(await run(0)).toMatchObject({
      delivered: 2,
      remainingDue: 2,
      heldStale: 1,
      oldestOutstanding: "2026-08-09T07:59:59.999Z",
    })
    const overlap = await Promise.all([run(0), run(0)])
    expect(overlap[0].processed + overlap[1].processed).toBe(2)
    expect(await run(0)).toMatchObject({
      delivered: 0,
      remainingDue: 0,
      heldStale: 1,
    })
    expect(await run(10)).toMatchObject({
      delivered: 2,
      remainingDue: 0,
      heldStale: 1,
    })
    expect(send).toHaveBeenCalledTimes(6)
    expect(
      new Set(send.mock.calls.map(([input]) => input.idempotencyKey)).size,
    ).toBe(6)
    const [held] = await database
      .select()
      .from(reminders)
      .where(eq(reminders.idempotencyKey, "interval/0"))
    expect(held).toMatchObject({ status: "pending", attemptCount: 0 })
  })

  it("counts a multi-workspace reminder backlog beyond 1000 without a mass send", async () => {
    for (const access of [fixture.first, fixture.second]) {
      const q = await createQuest(database, access, questCommand())
      await database.execute(sql`insert into reminders(workspace_id,user_id,quest_id,channel,remind_at,next_attempt_at,timezone,idempotency_key)
       select ${access.workspaceId}::uuid,${access.userId}::uuid,${q.id}::uuid,'in_app','2026-08-10 08:00+00','2026-08-10 08:00+00','UTC',gen_random_uuid()::text from generate_series(1,600)`)
    }
    const send = vi.fn()
    const start = performance.now()
    const result = await processDueReminders(
      database,
      { send },
      { now: new Date("2026-08-10T08:05Z") },
    )
    console.info("reminders capacity", {
      durationMs: Math.round(performance.now() - start),
      ...result,
    })
    expect(result).toMatchObject({
      processed: 3,
      delivered: 3,
      remainingDue: 1197,
      heldStale: 0,
      oldestOutstanding: "2026-08-10T08:00:00.000Z",
    })
    expect(send).not.toHaveBeenCalled()
  })

  it("delivers once under duplicate worker invocation and records an in-app notification", async () => {
    const quest = await createQuest(database, fixture.first, questCommand())
    await createReminder(
      database,
      fixture.first,
      {
        channel: "email",
        questId: quest.id,
        remindAt: new Date("2026-08-10T08:00:00.000Z"),
        timezone: "UTC",
      },
      new Date("2026-08-09T08:00:00.000Z"),
    )
    const send = vi.fn().mockResolvedValue({ providerMessageId: "email_1" })
    const provider: ReminderDeliveryProvider = { send }
    const now = new Date("2026-08-10T08:00:00.000Z")

    const first = await processDueReminders(database, provider, { now })
    const duplicate = await processDueReminders(database, provider, { now })

    expect(first).toMatchObject({ delivered: 1, processed: 1 })
    expect(duplicate).toMatchObject({ delivered: 0, processed: 0 })
    expect(send).toHaveBeenCalledTimes(1)
    const inbox = await getReminderInbox(fixture.first, { database, now })
    const alert = inbox.notifications?.[0]
    expect(alert?.questId).toBe(quest.id)
    if (!alert) throw new Error("Missing in-app reminder")
    await expect(
      markNotificationRead(database, fixture.second, [alert.id]),
    ).rejects.toMatchObject({ code: "NOT_FOUND" })
    await markNotificationRead(database, fixture.first, [alert.id])
    expect(
      (await getReminderInbox(fixture.first, { database, now })).notifications,
    ).toBeUndefined()
    await expect(
      database.select().from(reminderDeliveries),
    ).resolves.toHaveLength(1)
    await expect(
      database.select().from(inAppNotifications),
    ).resolves.toHaveLength(1)
  })

  it("removes terminal reminders together with dependent notifications and deliveries", async () => {
    const { deleteTerminalRemindersBefore } =
      await import("./repositories/reminder-retention-repository")
    const quest = await createQuest(database, fixture.first, questCommand())
    const now = new Date("2026-08-10T08:00:00Z")
    await createReminder(
      database,
      fixture.first,
      { channel: "in_app", questId: quest.id, remindAt: now, timezone: "UTC" },
      new Date("2026-08-09T08:00:00Z"),
    )
    await processDueReminders(database, { send: vi.fn() }, { now })
    expect(await deleteTerminalRemindersBefore(database, now)).toEqual({
      reminders: 1,
      inAppNotifications: 1,
      reminderDeliveries: 1,
    })
  })
  it("stops scheduled email reminders once email consent is withdrawn", async () => {
    const quest = await createQuest(database, fixture.first, questCommand())
    await createReminder(
      database,
      fixture.first,
      {
        channel: "email",
        questId: quest.id,
        remindAt: new Date("2026-08-10T08:00:00.000Z"),
        timezone: "UTC",
      },
      new Date("2026-08-09T08:00:00.000Z"),
    )
    const current = await getUserSettings(fixture.first, database)
    const withdrawnAt = new Date("2026-08-09T09:00:00.000Z")
    const withdrawn = await updateEmailReminderConsent(
      database,
      fixture.first,
      { enabled: false, expectedVersion: current.version },
      withdrawnAt,
    )
    expect(withdrawn).toMatchObject({
      emailRemindersConsentChangedAt: withdrawnAt,
      emailRemindersEnabled: false,
      version: current.version + 1,
    })
    await expect(
      updateEmailReminderConsent(database, fixture.first, {
        enabled: true,
        expectedVersion: current.version,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" })

    const send = vi.fn().mockResolvedValue({ providerMessageId: "email_1" })
    const result = await processDueReminders(
      database,
      { send },
      { now: new Date("2026-08-10T08:00:00.000Z") },
    )

    expect(send).not.toHaveBeenCalled()
    expect(result).toMatchObject({ delivered: 0 })
    const [record] = await database.select().from(reminders)
    expect(record?.status).toBe("cancelled")
  })

  it("rechecks consent when withdrawal commits after a reminder is claimed", async () => {
    const quest = await createQuest(database, fixture.first, questCommand())
    await createReminder(
      database,
      fixture.first,
      {
        channel: "email",
        questId: quest.id,
        remindAt: new Date("2026-08-10T08:00:00.000Z"),
        timezone: "UTC",
      },
      new Date("2026-08-09T08:00:00.000Z"),
    )

    const changed = Promise.withResolvers<void>()
    const release = Promise.withResolvers<void>()
    const withdrawal = database.transaction(async (transaction) => {
      await transaction
        .update(userSettings)
        .set({ emailRemindersEnabled: false })
        .where(eq(userSettings.userId, fixture.first.userId))
      changed.resolve()
      await release.promise
    })
    await changed.promise

    const send = vi.fn().mockResolvedValue({ providerMessageId: "email_1" })
    const processing = processDueReminders(
      database,
      { send },
      { now: new Date("2026-08-10T08:00:00.000Z") },
    )
    try {
      await vi.waitFor(async () => {
        const [record] = await database.select().from(reminders)
        expect(record?.status).toBe("processing")
      })
    } finally {
      release.resolve()
      await withdrawal
      await processing
    }

    await expect(processing).resolves.toMatchObject({
      cancelled: 1,
      delivered: 0,
    })
    expect(send).not.toHaveBeenCalled()
  })

  it("retries with a cap and logs only operational identifiers", async () => {
    const quest = await createQuest(
      database,
      fixture.first,
      questCommand({ title: "Private medical appointment" }),
    )
    await createReminder(
      database,
      fixture.first,
      {
        channel: "email",
        questId: quest.id,
        remindAt: new Date("2026-08-10T08:00:00.000Z"),
        timezone: "UTC",
      },
      new Date("2026-08-09T08:00:00.000Z"),
    )
    const provider: ReminderDeliveryProvider = {
      send: vi
        .fn()
        .mockRejectedValue(new ReminderProviderError("test_failure")),
    }
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined)

    await processDueReminders(database, provider, {
      now: new Date("2026-08-10T08:00:00.000Z"),
    })
    await processDueReminders(database, provider, {
      now: new Date("2026-08-10T08:01:00.000Z"),
    })
    const final = await processDueReminders(database, provider, {
      now: new Date("2026-08-10T08:06:00.000Z"),
    })

    expect(final).toMatchObject({
      failed: 1,
      processed: 1,
      exhausted: 1,
      retrying: 0,
    })
    const [record] = await database.select().from(reminders)
    expect(record).toMatchObject({ attemptCount: 3, status: "failed" })
    const logged = JSON.stringify(log.mock.calls)
    expect(logged).not.toContain("Private medical appointment")
    expect(logged).not.toContain("@example.com")
    log.mockRestore()
  })

  it.each(["completion", "miss"] as const)(
    "carries a fired reminder across DST after a %s",
    async (outcome) => {
      await database
        .update(userSettings)
        .set({ timezone: "America/New_York" })
        .where(eq(userSettings.userId, fixture.first.userId))
      const quest = await createQuest(
        database,
        fixture.first,
        questCommand({
          dueAt: new Date("2026-03-07T14:00:00.000Z"),
          recurrenceRule: "RRULE:FREQ=DAILY",
          title: "Daily local Quest",
        }),
      )
      await createReminder(
        database,
        fixture.first,
        {
          channel: "in_app",
          questId: quest.id,
          remindAt: new Date("2026-03-07T13:00:00.000Z"),
          timezone: "America/New_York",
        },
        new Date("2026-03-01T12:00:00.000Z"),
      )

      const provider: ReminderDeliveryProvider = { send: vi.fn() }
      const delivered = await processDueReminders(database, provider, {
        now: new Date("2026-03-07T13:30:00.000Z"),
      })
      expect(delivered.delivered).toBe(1)

      const afterDeadline = new Date("2026-03-07T15:00:00.000Z")
      if (outcome === "completion") {
        await completeQuest(
          database,
          fixture.first,
          { expectedVersion: quest.version, questId: quest.id },
          afterDeadline,
          randomUUID(), // An offline completion delivered after the deadline.
        )
      } else {
        expect(
          await failOverdueQuests(database, fixture.first, afterDeadline),
        ).toMatchObject({ failed: 1 })
      }

      const [successor] = await getQuestList(fixture.first, "active", {
        database,
      })
      expect(successor).toMatchObject({
        dueAt: "2026-03-08T13:00:00.000Z",
        recurrenceSequence: 1,
        recurrenceTimezone: "America/New_York",
        title: "Daily local Quest",
      })
      const schedules = await getReminderList(fixture.first, database)
      expect(schedules.map(({ remindAt }) => remindAt).sort()).toEqual([
        "2026-03-07T13:00:00.000Z",
        "2026-03-08T12:00:00.000Z",
      ])
    },
  )
})
