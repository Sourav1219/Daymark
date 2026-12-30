import "server-only"

import { randomUUID } from "node:crypto"

import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  ne,
  or,
  sql,
} from "drizzle-orm"

import { remainingReminderSlots } from "@/lib/resource-quotas"
import type { DatabaseExecutor } from "@/db/client"
import {
  type PendingSchedule,
  inAppNotifications,
  reminderDeliveries,
  reminders,
  tasks,
  userSettings,
  users,
  workspaceMembers,
  workspaces,
} from "@/db/schema"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import type {
  DueSoonQuestView,
  NotificationView,
  ReminderChannel,
  ReminderStatus,
  ReminderView,
} from "@/features/reminders/domain/types"

export type ReminderRecord = Readonly<{
  heldAt: Date | null
  attemptCount: number
  channel: ReminderChannel
  id: string
  maxAttempts: number
  nextAttemptAt: Date
  questId: string
  remindAt: Date
  status: ReminderStatus
  timezone: string
  userId: string
  version: number
  workspaceId: string
}>

export type ClaimedReminder = ReminderRecord &
  Readonly<{
    idempotencyKey: string
    recipientEmail: string
  }>

const reminderSelection = {
  heldAt: reminders.heldAt,
  attemptCount: reminders.attemptCount,
  channel: reminders.channel,
  id: reminders.id,
  maxAttempts: reminders.maxAttempts,
  nextAttemptAt: reminders.nextAttemptAt,
  questId: reminders.questId,
  remindAt: reminders.remindAt,
  status: reminders.status,
  timezone: reminders.timezone,
  userId: reminders.userId,
  version: reminders.version,
  workspaceId: reminders.workspaceId,
}

export async function findActiveReminderTask(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
) {
  const [quest] = await database
    .select({ dueAt: tasks.dueAt })
    .from(tasks)
    .where(
      and(
        eq(tasks.id, questId),
        eq(tasks.workspaceId, access.workspaceId),
        eq(tasks.status, "open"),
        isNull(tasks.deletedAt),
      ),
    )
    .limit(1)

  return quest
}

export async function createReminderRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  input: Readonly<{
    channel: ReminderChannel
    questId: string
    remindAt: Date
    timezone: string
  }>,
): Promise<ReminderRecord | null> {
  const id = randomUUID()
  const [created] = await database
    .insert(reminders)
    .values({
      channel: input.channel,
      id,
      idempotencyKey: `quest-reminder/${id}`,
      nextAttemptAt: input.remindAt,
      questId: input.questId,
      remindAt: input.remindAt,
      timezone: input.timezone,
      userId: access.userId,
      workspaceId: access.workspaceId,
    })
    .returning(reminderSelection)

  return created ?? null
}

export async function findReminderRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  reminderId: string,
): Promise<ReminderRecord | null> {
  const [record] = await database
    .select(reminderSelection)
    .from(reminders)
    .where(
      and(
        eq(reminders.id, reminderId),
        eq(reminders.workspaceId, access.workspaceId),
        eq(reminders.userId, access.userId),
        isNull(reminders.deletedAt),
      ),
    )
    .limit(1)

  return record ?? null
}

export async function updateReminderRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  input: Readonly<{
    channel: ReminderChannel
    expectedVersion: number
    questId: string
    remindAt: Date
    reminderId: string
    timezone: string
  }>,
): Promise<ReminderRecord | null> {
  const [updated] = await database
    .update(reminders)
    .set({
      heldAt: null,
      attemptCount: 0,
      channel: input.channel,
      lastErrorCode: null,
      nextAttemptAt: input.remindAt,
      processingStartedAt: null,
      questId: input.questId,
      remindAt: input.remindAt,
      status: "pending",
      timezone: input.timezone,
      updatedAt: new Date(),
      version: sql`${reminders.version} + 1`,
    })
    .where(
      and(
        eq(reminders.id, input.reminderId),
        eq(reminders.workspaceId, access.workspaceId),
        eq(reminders.userId, access.userId),
        eq(reminders.version, input.expectedVersion),
        inArray(reminders.status, ["pending", "retrying"]),
        isNull(reminders.deletedAt),
      ),
    )
    .returning(reminderSelection)

  return updated ?? null
}

export async function cancelReminderRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  input: Readonly<{ expectedVersion: number; reminderId: string }>,
): Promise<ReminderRecord | null> {
  const [cancelled] = await database
    .update(reminders)
    .set({
      nextAttemptAt: new Date(),
      processingStartedAt: null,
      status: "cancelled",
      heldAt: null,
      updatedAt: new Date(),
      version: sql`${reminders.version} + 1`,
    })
    .where(
      and(
        eq(reminders.id, input.reminderId),
        eq(reminders.workspaceId, access.workspaceId),
        eq(reminders.userId, access.userId),
        eq(reminders.version, input.expectedVersion),
        inArray(reminders.status, ["pending", "retrying"]),
        isNull(reminders.deletedAt),
      ),
    )
    .returning(reminderSelection)

  if (cancelled)
    await withdrawPendingReminders(database, access.userId, input.reminderId)
  return cancelled ?? null
}

export async function listReminderViews(
  database: DatabaseExecutor,
  access: AccessContext,
  limit = 100,
  offset = 0,
): Promise<readonly ReminderView[]> {
  const rows = await database
    .select({
      attemptCount: reminders.attemptCount,
      channel: reminders.channel,
      id: reminders.id,
      questId: reminders.questId,
      questTitle: tasks.title,
      held: sql<boolean>`${reminders.heldAt} is not null`,
      remindAt: reminders.remindAt,
      status: reminders.status,
      timezone: reminders.timezone,
      version: reminders.version,
    })
    .from(reminders)
    .innerJoin(
      tasks,
      and(
        eq(tasks.id, reminders.questId),
        eq(tasks.workspaceId, reminders.workspaceId),
      ),
    )
    .where(
      and(
        eq(reminders.workspaceId, access.workspaceId),
        eq(reminders.userId, access.userId),
        isNull(reminders.deletedAt),
        isNull(tasks.purgedAt),
      ),
    )
    .orderBy(
      sql`case when ${reminders.heldAt} is null and ${reminders.status} in ('pending', 'retrying', 'processing') then 0 else 1 end`,
      asc(reminders.remindAt),
      desc(reminders.updatedAt),
      asc(reminders.id),
    )
    .limit(limit)
    .offset(offset)

  return rows.map((row) => ({
    ...row,
    remindAt: row.remindAt.toISOString(),
  }))
}

export async function listNotificationViews(
  database: DatabaseExecutor,
  access: AccessContext,
  limit = 20,
): Promise<readonly NotificationView[]> {
  const rows = await database
    .select({
      createdAt: inAppNotifications.createdAt,
      dueAt: tasks.dueAt,
      id: inAppNotifications.id,
      questId: inAppNotifications.questId,
      questTitle: tasks.title,
      readAt: inAppNotifications.readAt,
    })
    .from(inAppNotifications)
    .innerJoin(
      tasks,
      and(
        eq(tasks.id, inAppNotifications.questId),
        eq(tasks.workspaceId, inAppNotifications.workspaceId),
      ),
    )
    .where(
      and(
        eq(inAppNotifications.workspaceId, access.workspaceId),
        eq(inAppNotifications.userId, access.userId),
        isNull(inAppNotifications.readAt),
        isNull(tasks.deletedAt),
        eq(tasks.status, "open"),
        isNull(tasks.purgedAt),
      ),
    )
    .orderBy(desc(inAppNotifications.createdAt))
    .limit(limit)

  return rows.map((row) => ({
    ...row,
    createdAt: row.createdAt.toISOString(),
    dueAt: row.dueAt?.toISOString() ?? null,
    readAt: row.readAt?.toISOString() ?? null,
  }))
}

export async function listDueSoonQuestViews(
  database: DatabaseExecutor,
  access: AccessContext,
  options: Readonly<{ limit?: number; now: Date; until?: Date }>,
): Promise<readonly DueSoonQuestView[]> {
  const rows = await database
    .select({ dueAt: tasks.dueAt, id: tasks.id, title: tasks.title })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        eq(tasks.status, "open"),
        isNull(tasks.deletedAt),
        isNotNull(tasks.dueAt),
        gt(tasks.dueAt, options.now),
        options.until ? lt(tasks.dueAt, options.until) : undefined,
      ),
    )
    .orderBy(asc(tasks.dueAt))
    .limit(Math.min(Math.max(options.limit ?? 20, 1), 50))

  return rows.flatMap((row) =>
    row.dueAt
      ? [{ dueAt: row.dueAt.toISOString(), id: row.id, title: row.title }]
      : [],
  )
}

export async function markNotificationReadRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  notificationId: string | readonly string[],
): Promise<boolean> {
  const [updated] = await database
    .update(inAppNotifications)
    .set({ readAt: new Date() })
    .where(
      and(
        inArray(
          inAppNotifications.id,
          typeof notificationId === "string"
            ? [notificationId]
            : [...notificationId],
        ),
        eq(inAppNotifications.workspaceId, access.workspaceId),
        eq(inAppNotifications.userId, access.userId),
        isNull(inAppNotifications.readAt),
      ),
    )
    .returning({ id: inAppNotifications.id })

  return Boolean(updated)
}

export async function recurringReminderTemplates(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  occurrence: Date,
): Promise<PendingSchedule["reminders"]> {
  const current = await database
    .select({
      sourceId: reminders.id,
      channel: reminders.channel,
      remindAt: reminders.remindAt,
      timezone: reminders.timezone,
      userId: reminders.userId,
    })
    .from(reminders)
    .where(
      and(
        eq(reminders.workspaceId, access.workspaceId),
        eq(reminders.questId, questId),
        inArray(reminders.status, [
          "pending",
          "retrying",
          "processing",
          "delivered",
          "failed",
        ]),
        isNull(reminders.deletedAt),
        emailDeliveryIsAllowed(database),
      ),
    )
    .orderBy(asc(reminders.id))
  return current.map(({ remindAt, ...rest }) => ({
    ...rest,
    leadMs: occurrence.getTime() - remindAt.getTime(),
  }))
}

export async function scheduleRecurringReminders(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  occurrence: Date,
  templates: PendingSchedule["reminders"],
  now: Date,
) {
  if (!templates.length) return []
  const available = Math.min(
    100,
    await remainingReminderSlots(database, access.workspaceId),
  )
  if (!available) return templates
  // A queued template can outlive both the original reminder and the
  // recipient's workspace membership. Re-check both access and consent.
  const candidates = templates.slice(0, available)
  const members = await database
    .select({
      id: workspaceMembers.userId,
      enabled: userSettings.emailRemindersEnabled,
    })
    .from(workspaceMembers)
    .leftJoin(userSettings, eq(userSettings.userId, workspaceMembers.userId))
    .where(
      and(
        eq(workspaceMembers.workspaceId, access.workspaceId),
        isNull(workspaceMembers.deletedAt),
        inArray(
          workspaceMembers.userId,
          candidates.map((item) => item.userId),
        ),
      ),
    )
  const allowed = new Map(members.map((member) => [member.id, member.enabled]))
  const batch = candidates.filter((item) =>
    item.channel === "email"
      ? allowed.get(item.userId)
      : allowed.has(item.userId),
  )
  if (batch.length)
    await database
      .insert(reminders)
      .values(
        batch.map(({ channel, userId, leadMs, sourceId, timezone }) => {
          const remindAt = new Date(occurrence.getTime() - leadMs)
          return {
            channel,
            questId,
            userId,
            workspaceId: access.workspaceId,
            timezone,
            remindAt,
            nextAttemptAt: remindAt > now ? remindAt : now,
            idempotencyKey: `series/${questId}/${sourceId}`,
          }
        }),
      )
      .onConflictDoNothing()
  return templates.slice(available)
}

async function withdrawPendingReminders(
  database: DatabaseExecutor,
  userId: string,
  sourceId?: string,
) {
  const filter = sourceId
    ? sql`item->>'sourceId'=${sourceId}`
    : sql`item->>'channel'='email'`
  await database.execute(sql`update ${tasks}
 set pending_schedule=jsonb_set(pending_schedule,'{reminders}',coalesce((
   select jsonb_agg(item) from jsonb_array_elements(pending_schedule->'reminders') item
   where not (item->>'userId'=${userId} and ${filter})
 ),'[]'::jsonb))
 where pending_schedule is not null and exists (select 1 from jsonb_array_elements(pending_schedule->'reminders') item where item->>'userId'=${userId} and ${filter})`)
}

export async function cancelInaccessibleReminders(
  database: DatabaseExecutor,
  now: Date,
): Promise<number> {
  const result = await database.execute(sql`
    with inaccessible as (
    select reminder.id from ${reminders} as reminder
    where reminder.deleted_at is null
      and reminder.status in ('pending', 'retrying', 'processing')
      and (
        -- The recipient withdrew consent for email reminders.
        (
          reminder.channel = 'email'
          and exists (
            select 1
            from ${userSettings} as settings
            where settings.user_id = reminder.user_id
              and settings.email_reminders_enabled = false
          )
        )
        or not exists (
          select 1
          from ${workspaceMembers} as member
          join ${workspaces} as workspace on workspace.id = member.workspace_id
          join ${tasks} as task
            on task.id = reminder.quest_id
            and task.workspace_id = reminder.workspace_id
          where member.user_id = reminder.user_id
            and member.workspace_id = reminder.workspace_id
            and member.deleted_at is null
            and workspace.deleted_at is null
            and task.deleted_at is null
            and (task.status in ('open','failed') or reminder.held_at is not null)
        )
      )
    order by reminder.id limit 100 for update skip locked
    )
    update ${reminders} as reminder
    set status='cancelled',held_at=null,processing_started_at=null,updated_at=${now.toISOString()}::timestamptz,version=version+1
    from inaccessible where reminder.id=inaccessible.id
    returning reminder.id
  `)

  return result.length
}

function emailDeliveryIsAllowed(database: DatabaseExecutor) {
  return or(
    ne(reminders.channel, "email"),
    exists(
      database
        .select({ userId: userSettings.userId })
        .from(userSettings)
        .where(
          and(
            eq(userSettings.userId, reminders.userId),
            eq(userSettings.emailRemindersEnabled, true),
          ),
        ),
    ),
  )
}

// Hold reminders older than one daily cycle or past their task deadline.
// Do not mark them sent, consume an attempt, or make them eligible for deletion.
function freshReminder(now: Date) {
  return and(
    isNull(reminders.heldAt),
    eq(tasks.status, "open"),
    gte(reminders.remindAt, new Date(now.getTime() - 86400000)),
    or(isNull(tasks.dueAt), gte(tasks.dueAt, now)),
  )
}

function availableForProcessing(now: Date) {
  const leaseExpiredAt = new Date(now.getTime() - 10 * 60_000)
  return or(
    inArray(reminders.status, ["pending", "retrying"]),
    and(
      eq(reminders.status, "processing"),
      lte(reminders.processingStartedAt, leaseExpiredAt),
    ),
  )
}

// Record the hold separately from delivery attempts. An extended deadline
// must never silently reactivate an old reminder. Only a user edit can do so.
export async function holdExpiredReminders(
  database: DatabaseExecutor,
  now: Date,
) {
  const ids = await database
    .select({ id: reminders.id })
    .from(reminders)
    .innerJoin(
      tasks,
      and(
        eq(tasks.id, reminders.questId),
        eq(tasks.workspaceId, reminders.workspaceId),
      ),
    )
    .where(
      and(
        isNull(reminders.heldAt),
        isNull(reminders.deletedAt),
        isNull(tasks.deletedAt),
        inArray(tasks.status, ["open", "failed"]),
        lte(reminders.remindAt, now),
        availableForProcessing(now),
        sql`not (${freshReminder(now)})`,
      ),
    )
    .orderBy(asc(reminders.remindAt), asc(reminders.id))
    .limit(1000)
    .for("update", { of: reminders, skipLocked: true })
  if (ids.length)
    await database
      .update(reminders)
      .set(holdFields(now))
      .where(
        inArray(
          reminders.id,
          ids.map((row) => row.id),
        ),
      )
}

function holdFields(now: Date) {
  return {
    heldAt: now,
    updatedAt: now,
    status: "pending" as const,
    processingStartedAt: null,
    version: sql`${reminders.version}+1`,
  }
}

function dueReminder(database: DatabaseExecutor, now: Date) {
  return and(
    isNull(reminders.deletedAt),
    isNull(tasks.deletedAt),
    or(inArray(tasks.status, ["open", "failed"]), isNotNull(reminders.heldAt)),
    isNull(workspaceMembers.deletedAt),
    isNull(workspaces.deletedAt),
    emailDeliveryIsAllowed(database),
    or(isNotNull(reminders.heldAt), lte(reminders.nextAttemptAt, now)),
    lte(reminders.remindAt, now),
    sql`${reminders.attemptCount} < ${reminders.maxAttempts}`,
    availableForProcessing(now),
  )
}

export async function reminderBacklog(database: DatabaseExecutor, now: Date) {
  const fresh = freshReminder(now)
  const [row] = await database
    .select({
      remainingDue: sql<number>`(count(*) filter(where ${fresh}))::int`,
      heldStale: sql<number>`(count(*) filter(where not (${fresh})))::int`,
      oldest: sql<string | null>`min(${reminders.remindAt})`,
    })
    .from(reminders)
    .innerJoin(
      tasks,
      and(
        eq(tasks.id, reminders.questId),
        eq(tasks.workspaceId, reminders.workspaceId),
      ),
    )
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.userId, reminders.userId),
        eq(workspaceMembers.workspaceId, reminders.workspaceId),
      ),
    )
    .innerJoin(workspaces, eq(workspaces.id, reminders.workspaceId))

    .where(dueReminder(database, now))
  const [counts] = await database
    .select({
      retrying: sql<number>`(count(*) filter(where status='retrying'))::int`,
      processing: sql<number>`(count(*) filter(where status='processing'))::int`,
      exhausted: sql<number>`(count(*) filter(where status='failed' and attempt_count>=max_attempts))::int`,
    })
    .from(reminders)
    .where(
      and(
        isNull(reminders.deletedAt),
        inArray(reminders.status, ["processing", "retrying", "failed"]),
      ),
    )
  return {
    remainingDue: row?.remainingDue ?? 0,
    heldStale: row?.heldStale ?? 0,
    oldestOutstanding: row?.oldest ? new Date(row.oldest).toISOString() : null,
    retrying: counts?.retrying ?? 0,
    processing: counts?.processing ?? 0,
    exhausted: counts?.exhausted ?? 0,
  }
}

export async function claimDueReminderRecords(
  database: DatabaseExecutor,
  now: Date,
  limit: number,
): Promise<readonly ClaimedReminder[]> {
  // Materialize one locked batch before changing any rows.
  const dueIds = await database
    .select({ id: reminders.id })
    .from(reminders)
    .innerJoin(
      tasks,
      and(
        eq(tasks.id, reminders.questId),
        eq(tasks.workspaceId, reminders.workspaceId),
      ),
    )
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.userId, reminders.userId),
        eq(workspaceMembers.workspaceId, reminders.workspaceId),
      ),
    )
    .innerJoin(workspaces, eq(workspaces.id, reminders.workspaceId))

    .where(and(dueReminder(database, now), freshReminder(now)))
    .orderBy(asc(reminders.nextAttemptAt), asc(reminders.id))
    .for("update", { of: reminders, skipLocked: true })
    .limit(limit)
  if (!dueIds.length) return []

  const rows = await database
    .update(reminders)
    .set({
      processingStartedAt: now,
      status: "processing",
      updatedAt: now,
      version: sql`${reminders.version} + 1`,
    })
    .where(
      inArray(
        reminders.id,
        dueIds.map((row) => row.id),
      ),
    )
    .returning({
      ...reminderSelection,
      idempotencyKey: reminders.idempotencyKey,
    })

  if (rows.length === 0) return []

  const recipients = await database
    .select({
      email: users.email,
      reminderId: reminders.id,
    })
    .from(reminders)
    .innerJoin(users, eq(users.id, reminders.userId))
    .where(
      inArray(
        reminders.id,
        rows.map((row) => row.id),
      ),
    )
  const emailByReminder = new Map(
    recipients.map((recipient) => [recipient.reminderId, recipient.email]),
  )

  return rows.flatMap((row) => {
    const recipientEmail = emailByReminder.get(row.id)
    return recipientEmail ? [{ ...row, recipientEmail }] : []
  })
}

/** Acquire workspace, consent and reminder locks in the order used by mutations. */
export async function lockReminderWorkspace(
  transaction: DatabaseExecutor,
  workspaceId: string,
) {
  const [workspace] = await transaction
    .select({ id: workspaces.id })
    .from(workspaces)
    .where(and(eq(workspaces.id, workspaceId), isNull(workspaces.deletedAt)))
    .for("key share")
  return Boolean(workspace)
}

export async function lockEmailReminderConsent(
  transaction: DatabaseExecutor,
  userId: string,
): Promise<boolean> {
  const [settings] = await transaction
    .select({ enabled: userSettings.emailRemindersEnabled })
    .from(userSettings)
    .where(eq(userSettings.userId, userId))
    .for("update")

  return settings?.enabled === true
}

export async function cancelClaimedReminder(
  database: DatabaseExecutor,
  reminder: ClaimedReminder,
  now: Date,
) {
  await database
    .update(reminders)
    .set({
      processingStartedAt: null,
      status: "cancelled",
      heldAt: null,
      updatedAt: now,
      version: sql`${reminders.version} + 1`,
    })
    .where(
      and(
        eq(reminders.id, reminder.id),
        eq(reminders.status, "processing"),
        eq(reminders.version, reminder.version),
      ),
    )
}

export async function lockClaimedReminder(
  transaction: DatabaseExecutor,
  reminder: ClaimedReminder,
  now: Date,
) {
  const [claimed] = await transaction
    .select({ id: reminders.id, fresh: sql<boolean>`${freshReminder(now)}` })
    .from(reminders)
    .innerJoin(
      tasks,
      and(
        eq(tasks.id, reminders.questId),
        eq(tasks.workspaceId, reminders.workspaceId),
      ),
    )
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.userId, reminders.userId),
        eq(workspaceMembers.workspaceId, reminders.workspaceId),
      ),
    )
    .innerJoin(users, eq(users.id, reminders.userId))
    .where(
      and(
        eq(reminders.id, reminder.id),
        isNull(workspaceMembers.deletedAt),
        isNull(tasks.deletedAt),
        inArray(tasks.status, ["open", "failed"]),
        reminder.channel === "email"
          ? eq(users.email, reminder.recipientEmail)
          : undefined,
        eq(reminders.version, reminder.version),
        eq(reminders.status, "processing"),
        isNull(reminders.deletedAt),
      ),
    )
    .for("update", { of: reminders })
  if (!claimed) return "inaccessible"
  if (!claimed.fresh) {
    await transaction
      .update(reminders)
      .set(holdFields(now))
      .where(eq(reminders.id, claimed.id))
    return "held"
  }
  return "ready"
}

export async function cancelScheduledEmailRemindersForUser(
  database: DatabaseExecutor,
  userId: string,
  now: Date,
) {
  await withdrawPendingReminders(database, userId)
  await database
    .update(reminders)
    .set({
      processingStartedAt: null,
      status: "cancelled",
      heldAt: null,
      updatedAt: now,
      version: sql`${reminders.version} + 1`,
    })
    .where(
      and(
        eq(reminders.userId, userId),
        eq(reminders.channel, "email"),
        inArray(reminders.status, ["pending", "retrying", "processing"]),
        isNull(reminders.deletedAt),
      ),
    )
}

export async function beginReminderDeliveryRecord(
  database: DatabaseExecutor,
  reminder: ClaimedReminder,
) {
  const [delivery] = await database
    .insert(reminderDeliveries)
    .values({
      attemptCount: reminder.attemptCount + 1,
      channel: reminder.channel,
      idempotencyKey: reminder.idempotencyKey,
      reminderId: reminder.id,
      status: "processing",
      workspaceId: reminder.workspaceId,
    })
    .onConflictDoUpdate({
      target: reminderDeliveries.idempotencyKey,
      set: {
        attemptCount: sql`case when ${reminderDeliveries.status} = 'delivered' then ${reminderDeliveries.attemptCount} else ${reminder.attemptCount + 1} end`,
        status: sql`case when ${reminderDeliveries.status} = 'delivered' then 'delivered' else 'processing' end`,
        updatedAt: new Date(),
      },
    })
    .returning()

  return delivery
}

export async function completeReminderDeliveryRecord(
  database: DatabaseExecutor,
  reminder: ClaimedReminder,
  providerMessageId: string | null,
  deliveredAt: Date,
  chargeAttempt = true,
): Promise<void> {
  await database
    .update(reminderDeliveries)
    .set({
      deliveredAt,
      errorCode: null,
      providerMessageId,
      status: "delivered",
      updatedAt: deliveredAt,
    })
    .where(eq(reminderDeliveries.idempotencyKey, reminder.idempotencyKey))

  await database
    .insert(inAppNotifications)
    .values({
      questId: reminder.questId,
      reminderId: reminder.id,
      userId: reminder.userId,
      workspaceId: reminder.workspaceId,
    })
    .onConflictDoNothing()

  await database
    .update(reminders)
    .set({
      ...(chargeAttempt
        ? { attemptCount: sql`${reminders.attemptCount} + 1` }
        : {}),
      deliveredAt,
      lastErrorCode: null,
      processingStartedAt: null,
      status: "delivered",
      updatedAt: deliveredAt,
      version: sql`${reminders.version} + 1`,
    })
    .where(
      and(eq(reminders.id, reminder.id), eq(reminders.status, "processing")),
    )
}

export async function failReminderDeliveryRecord(
  database: DatabaseExecutor,
  reminder: ClaimedReminder,
  errorCode: string,
  nextAttemptAt: Date,
  failedAt: Date,
): Promise<"delivered" | "failed" | "retrying"> {
  const attemptedCount = reminder.attemptCount + 1
  const terminal = attemptedCount >= reminder.maxAttempts
  const status = terminal ? "failed" : "retrying"

  const [failedDelivery] = await database
    .update(reminderDeliveries)
    .set({ errorCode, status: "failed", updatedAt: failedAt })
    .where(
      and(
        eq(reminderDeliveries.idempotencyKey, reminder.idempotencyKey),
        ne(reminderDeliveries.status, "delivered"),
      ),
    )
    .returning({ id: reminderDeliveries.id })

  // A concurrent worker may have committed delivery while this worker was
  // handling a provider error. Never downgrade that durable outcome.
  if (!failedDelivery) {
    const [delivered] = await database
      .select({
        deliveredAt: reminderDeliveries.deliveredAt,
        providerMessageId: reminderDeliveries.providerMessageId,
      })
      .from(reminderDeliveries)
      .where(
        and(
          eq(reminderDeliveries.idempotencyKey, reminder.idempotencyKey),
          eq(reminderDeliveries.status, "delivered"),
        ),
      )
      .limit(1)
    if (delivered) {
      await completeReminderDeliveryRecord(
        database,
        reminder,
        delivered.providerMessageId,
        delivered.deliveredAt ?? failedAt,
        false,
      )
      return "delivered"
    }
  }

  await database
    .update(reminders)
    .set({
      attemptCount: attemptedCount,
      lastErrorCode: errorCode,
      nextAttemptAt,
      processingStartedAt: null,
      status,
      updatedAt: failedAt,
      version: sql`${reminders.version} + 1`,
    })
    .where(
      and(eq(reminders.id, reminder.id), eq(reminders.status, "processing")),
    )

  return status
}
