// @vitest-environment node

import { randomUUID } from "node:crypto"

import { eq } from "drizzle-orm"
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
  accounts,
  activityEvents,
  attachmentErasures,
  attachments,
  gates,
  groupStudyActivities,
  groupStudyBlocks,
  groupStudyParticipants,
  groupStudySessions,
  inAppNotifications,
  labels,
  pushSubscriptions,
  questLabels,
  reminderDeliveries,
  reminders,
  sessions,
  tasks,
  timerSessions,
  userProgression,
  userSettings,
  users,
  verifications,
  workspaceMembers,
  workspaces,
  xpLedger,
} from "@/db/schema"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { processAttachmentErasures } from "@/features/attachments/mutations/attachment-erasure-service"
import {
  streamAccountExport,
  accountExportSummary,
  buildAccountExport,
} from "@/features/authentication/export/account-export-service"
import { deleteUserAndOwnedData } from "@/features/authentication/mutations/account-deletion-service"
import { resetUserContentData } from "@/features/authentication/mutations/account-data-reset-service"
import {
  listActiveSessionRecords,
  revokeSessionRecord,
} from "@/features/authentication/repositories/session-management-repository"
import { hashPasswordResetIdentifier } from "@/features/authentication/server/password-reset-identifier"
import { provisionPersonalWorkspace } from "@/features/workspaces/application/provision-personal-workspace"
import { findWorkspaceAccess } from "@/features/workspaces/infrastructure/workspace-access-repository"
import { clearReminderFixtures } from "@/test/clear-reminder-fixtures"

const testDatabaseUrl = process.env.TEST_DATABASE_URL
const integrationDescribe = testDatabaseUrl
  ? describe.sequential
  : describe.skip

async function createUser(
  database: Database,
  name: string,
): Promise<{ access: AccessContext; userId: string }> {
  const userId = randomUUID()
  await database.insert(users).values({
    email: `acct-${userId}@example.com`,
    id: userId,
    name,
  })
  const workspaceId = await provisionPersonalWorkspace(database, {
    id: userId,
    name,
  })
  const access = await findWorkspaceAccess(database, {
    userId,
    workspaceId,
  })
  if (!access) throw new Error("Expected account fixture workspace access")
  return { access, userId }
}

async function seedWorkspaceContent(
  database: Database,
  owner: AccessContext,
): Promise<void> {
  await database.insert(tasks).values({
    createdByUserId: owner.userId,
    priority: "high",
    status: "open",
    title: "Purge candidate",
    workspaceId: owner.workspaceId,
  })
  await database.insert(gates).values({
    createdByUserId: owner.userId,
    name: "Home list",
    workspaceId: owner.workspaceId,
  })
  await database.insert(labels).values({
    colorToken: "system-blue",
    createdByUserId: owner.userId,
    name: "Focus",
    workspaceId: owner.workspaceId,
  })
  const [task] = await database
    .select({ id: tasks.id })
    .from(tasks)
    .where(eq(tasks.workspaceId, owner.workspaceId))
  const [label] = await database
    .select({ id: labels.id })
    .from(labels)
    .where(eq(labels.workspaceId, owner.workspaceId))
  if (task && label) {
    await database.insert(questLabels).values({
      createdByUserId: owner.userId,
      labelId: label.id,
      questId: task.id,
      workspaceId: owner.workspaceId,
    })
  }
  const [reminder] = await database
    .insert(reminders)
    .values({
      channel: "in_app",
      idempotencyKey: `rem-${randomUUID()}`,
      nextAttemptAt: new Date("2026-08-21T09:00:00.000Z"),
      questId: task?.id ?? randomUUID(),
      remindAt: new Date("2026-08-21T09:00:00.000Z"),
      status: "pending",
      timezone: "UTC",
      userId: owner.userId,
      workspaceId: owner.workspaceId,
    })
    .returning({ id: reminders.id })
  if (task && reminder) {
    await database.insert(inAppNotifications).values({
      kind: "quest_reminder_due",
      questId: task.id,
      reminderId: reminder.id,
      userId: owner.userId,
      workspaceId: owner.workspaceId,
    })
  }
  await database.insert(timerSessions).values({
    accumulatedMs: 1_000,
    endedAt: new Date("2026-08-20T10:01:00.000Z"),
    lastStartedAt: null,
    startedAt: new Date("2026-08-20T10:00:00.000Z"),
    status: "completed",
    subject: "Deep work",
    updatedAt: new Date("2026-08-20T10:01:00.000Z"),
    userId: owner.userId,
    workspaceId: owner.workspaceId,
  })
  const [event] = await database
    .insert(activityEvents)
    .values({
      actorUserId: owner.userId,
      eventType: "quest_completed",
      idempotencyKey: `evt-${randomUUID()}`,
      occurredAt: new Date("2026-08-20T10:01:00.000Z"),
      payload: {
        currentStreak: 0,
        priority: "high",
        questTitle: "Purge candidate",
        questVersion: 1,
        rank: "E",
        rankAdvanced: false,
        streakIncreased: false,
        timezone: "UTC",
        totalXp: 12,
        xpDelta: 12,
      },
      subjectId: task?.id ?? randomUUID(),
      workspaceId: owner.workspaceId,
    })
    .returning({ id: activityEvents.id })
  if (task && event) {
    await database.insert(xpLedger).values({
      activityEventId: event.id,
      earnedForLocalDate: "2026-08-20",
      questId: task.id,
      reason: "quest_completion",
      userId: owner.userId,
      workspaceId: owner.workspaceId,
      xpDelta: 12,
    })
  }
  // Provisioning already seeds the progression projection; level it up.
  await database
    .update(userProgression)
    .set({ experiencePoints: 120, hunterLevel: 2 })
    .where(eq(userProgression.userId, owner.userId))
  // Provisioning already seeds user settings.
  await database.insert(pushSubscriptions).values({
    auth: "auth",
    endpoint: `https://push.example.test/${randomUUID()}`,
    p256dh: "p256dh",
    userId: owner.userId,
  })
  await database.insert(attachments).values({
    expectedByteSize: 10,
    questId: task?.id ?? randomUUID(),
    requestedContentType: "application/pdf",
    storageKey: `workspaces/${owner.workspaceId}/tasks/att-${randomUUID()}`,
    uploadExpiresAt: new Date(Date.now() + 60_000),
    uploadedByUserId: owner.userId,
    workspaceId: owner.workspaceId,
  })
}

integrationDescribe("account security and data lifecycle", () => {
  let database: Database

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error("TEST_DATABASE_URL is required for integration tests")
    }
    database = createDatabase(testDatabaseUrl)
  })

  beforeEach(async () => {
    await database.delete(attachmentErasures)
    await database.delete(verifications)
    await clearReminderFixtures(database)
    await database.delete(groupStudyActivities)
    await database.delete(groupStudyParticipants)
    await database.delete(groupStudySessions)
    await database.delete(timerSessions)
    await database.delete(questLabels)
    await database.delete(tasks)
    await database.delete(labels)
    await database.delete(gates)
    await database.delete(workspaces)
    await database.delete(users)
  })

  afterAll(async () => {
    if (database) await database.$client.end({ timeout: 2 })
  })

  it("lists and revokes sessions without touching other users", async () => {
    const first = await createUser(database, "Ada Lovelace")
    const second = await createUser(database, "Grace Hopper")
    const now = new Date()
    await database.insert(sessions).values([
      {
        expiresAt: new Date(now.getTime() + 86_400_000),
        ipAddress: "203.0.113.10",
        token: `tok-a-${randomUUID()}`,
        userAgent: "HeadlessChrome",
        userId: second.userId,
      },
      {
        expiresAt: new Date(now.getTime() + 86_400_000),
        token: `tok-b-${randomUUID()}`,
        userId: second.userId,
      },
      {
        expiresAt: new Date(now.getTime() - 1_000),
        token: `tok-expired-${randomUUID()}`,
        userId: second.userId,
      },
    ])

    const active = await listActiveSessionRecords(database, second.userId, now)
    expect(active).toHaveLength(2)
    expect(
      active.some((session) => session.userAgent === "HeadlessChrome"),
    ).toBe(true)

    expect(
      await revokeSessionRecord(database, {
        sessionId: active[1]?.id ?? "",
        userId: second.userId,
      }),
    ).toBe(true)
    // A session owned by somebody else can never be revoked through this path.
    expect(
      await revokeSessionRecord(database, {
        sessionId: active[0]?.id ?? "",
        userId: first.userId,
      }),
    ).toBe(false)

    expect(
      await listActiveSessionRecords(database, second.userId, now),
    ).toHaveLength(1)
  })

  it("exports the workspace snapshot as a serializable payload", async () => {
    const owner = await createUser(database, "Ada Lovelace")
    await seedWorkspaceContent(database, owner.access)

    const payload = await buildAccountExport(database, owner.access)

    expect(() => JSON.stringify(payload)).not.toThrow()
    expect(payload.account).toMatchObject({
      email: expect.stringMatching(/^acct-.+@example\.com$/u),
      name: "Ada Lovelace",
    })
    const exportedTasks = payload.tasks as ReadonlyArray<{ title: string }>
    expect(exportedTasks[0]?.title).toBe("Purge candidate")
    expect(payload.progression).toEqual(
      expect.arrayContaining([expect.objectContaining({ hunterLevel: 2 })]),
    )
    expect(payload.securityExclusions).toEqual(expect.any(Array))

    await database
      .update(tasks)
      .set({ deletedAt: new Date(), purgedAt: new Date() })
      .where(eq(tasks.workspaceId, owner.access.workspaceId))

    const afterDeletion = await buildAccountExport(database, owner.access)
    expect(afterDeletion.tasks).toEqual([])
    expect(afterDeletion.activityEvents).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          payload: expect.objectContaining({ questTitle: "Deleted task" }),
        }),
      ]),
    )
  })

  it("identifies an export that cannot fit every task", async () => {
    const { access } = await createUser(database, "Export boundary")
    await database.$client`insert into tasks(workspace_id,created_by_user_id,title,position) select ${access.workspaceId},${access.userId},'Sample '||i,i from generate_series(1,5001) i`
    const payload = await buildAccountExport(database, access)
    expect(payload.tasks).toHaveLength(5000)
    expect(payload.exportMetadata).toMatchObject({ partialSections: ["tasks"] })
    const full = await new Response(
      streamAccountExport(database, access),
    ).json()
    expect(full.tasks).toHaveLength(5001)
    expect(full.exportMetadata.partialSections).toEqual([])
  })

  it("streams a stable snapshot across equal timestamps, updates and large histories", async () => {
    const { access } = await createUser(database, "Full export")
    const other = await createUser(database, "Private user")
    await seedWorkspaceContent(database, other.access)
    const { userId, workspaceId } = access
    await database.$client`insert into tasks(workspace_id,created_by_user_id,title) select ${workspaceId},${userId},'Original '||n from generate_series(1,10000) n`
    await database.$client`insert into timer_sessions(workspace_id,user_id,subject,status,last_started_at,ended_at) select ${workspaceId},${userId},'Focus '||n,'completed',null,now() from generate_series(1,50000) n`
    await database.$client`insert into attachments(workspace_id,uploaded_by_user_id,quest_id,storage_key,requested_content_type,expected_byte_size,upload_expires_at,status)
      select workspace_id,created_by_user_id,id,'private-key/'||id,'application/pdf',10,now(),'failed'
      from tasks where workspace_id=${workspaceId} limit 2001`
    const [room] = await database
      .insert(groupStudySessions)
      .values({
        hostUserId: userId,
        workspaceId,
        joinCode: randomUUID().slice(0, 8).toUpperCase(),
        expiresAt: new Date(Date.now() + 3600000),
        subject: "Study",
      })
      .returning()
    const [timer] = await database
      .select({ id: timerSessions.id })
      .from(timerSessions)
      .where(eq(timerSessions.userId, userId))
      .limit(1)
    if (!room || !timer) throw new Error("Missing shared activity fixture")
    const [participant] = await database
      .insert(groupStudyParticipants)
      .values({ groupSessionId: room.id, userId, timerSessionId: timer.id })
      .returning()
    if (!participant) throw new Error("Missing participant")
    await database.$client`insert into group_study_activities(group_session_id,participant_id,user_id,action,timer_elapsed_ms)
      select ${room.id},${participant.id},${userId},'paused',i from generate_series(1,2001) i`
    await database.$client`with events as (
    insert into activity_events(actor_user_id,workspace_id,subject_id,event_type,payload,idempotency_key,occurred_at)
    select ${userId},${workspaceId},id,'quest_completed','{}','export/'||id,now() from tasks where workspace_id=${workspaceId} limit 3000 returning *)
    insert into xp_ledger(workspace_id,user_id,activity_event_id,quest_id,xp_delta,reason,earned_for_local_date)
    select workspace_id,actor_user_id,id,subject_id,10,'quest_completion',current_date from events`
    expect(await accountExportSummary(database, access, {})).toMatchObject({
      tasks: 10000,
    })
    const start = performance.now()
    const reader = streamAccountExport(database, access).getReader()
    const first = await reader.read()
    expect(first.done).toBe(false)
    await database
      .update(tasks)
      .set({ title: "Changed during download" })
      .where(eq(tasks.workspaceId, workspaceId))
    const decoder = new TextDecoder()
    let content = decoder.decode(first.value)
    let maxBytes = 0
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      maxBytes = Math.max(maxBytes, value.byteLength)
      content += decoder.decode(value)
    }
    const data = JSON.parse(content)
    console.info("export capacity", {
      durationMs: Math.round(performance.now() - start),
      maxBytes,
    })
    for (const [key, count] of Object.entries({
      tasks: 10000,
      focusSessions: 50000,
      xpLedger: 3000,
      activityEvents: 3000,
      attachments: 2001,
    })) {
      expect(data[key]).toHaveLength(count)
      expect(new Set(data[key].map((row: { id: string }) => row.id)).size).toBe(
        count,
      )
    }
    expect(content).not.toContain("Changed during download")
    expect(content).not.toContain("Purge candidate")
    expect(content).not.toContain("private-key/")
    expect(data.sharedGroupActivity).toHaveLength(2001)
    expect(
      new Set(
        data.sharedGroupActivity.map(
          (item: { timerElapsedMs: number }) => item.timerElapsedMs,
        ),
      ).size,
    ).toBe(2001)
    expect(data.sharedGroups[0]).not.toHaveProperty("joinCode")
    expect(data.sharingInformation.workspaceMemberships).toHaveLength(1)
    expect(data.exportMetadata.partialSections).toEqual([])
  }, 60000)

  it("exports empty sections and aborts an interrupted read without a valid closing document", async () => {
    const { access } = await createUser(database, "Empty")
    const stream = streamAccountExport(database, access)
    const reader = stream.getReader()
    const first = await reader.read()
    expect(() => JSON.parse(new TextDecoder().decode(first.value))).toThrow()
    await reader.cancel()
    const controller = new AbortController()
    const next = streamAccountExport(
      database,
      access,
      {},
      controller.signal,
    ).getReader()
    await next.read()
    controller.abort()
    await expect(next.read()).rejects.toThrow()
    const data = await new Response(
      streamAccountExport(database, access),
    ).json()
    expect(data).toMatchObject({
      tasks: [],
      focusSessions: [],
      attachments: [],
      xpLedger: [],
      sharedGroups: [],
    })
  })

  it("resets personal content and progression while preserving the account", async () => {
    const owner = await createUser(database, "Ada Lovelace")
    const outsider = await createUser(database, "Grace Hopper")
    await seedWorkspaceContent(database, owner.access)
    await seedWorkspaceContent(database, outsider.access)
    await database.insert(sessions).values({
      expiresAt: new Date(Date.now() + 86_400_000),
      token: `tok-reset-${randomUUID()}`,
      userId: owner.userId,
    })

    const summary = await resetUserContentData(database, owner.access)

    expect(summary.attachmentKeys).toHaveLength(1)
    const deleteObject = vi
      .fn()
      .mockRejectedValueOnce(new Error("storage temporarily unavailable"))
      .mockResolvedValueOnce(undefined)
    const attemptAt = new Date()
    await expect(
      processAttachmentErasures(database, { deleteObject }, attemptAt),
    ).resolves.toEqual({ failed: 1, processed: 1, removed: 0 })
    expect(await database.select().from(attachmentErasures)).toHaveLength(1)
    await expect(
      processAttachmentErasures(
        database,
        { deleteObject },
        new Date(attemptAt.getTime() + 600_001),
      ),
    ).resolves.toEqual({ failed: 0, processed: 1, removed: 1 })
    expect(await database.select().from(attachmentErasures)).toHaveLength(0)
    expect(
      await database.select().from(users).where(eq(users.id, owner.userId)),
    ).toHaveLength(1)
    expect(
      await database
        .select()
        .from(workspaces)
        .where(eq(workspaces.id, owner.access.workspaceId)),
    ).toHaveLength(1)
    expect(
      await database
        .select()
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, owner.userId)),
    ).toHaveLength(1)
    expect(
      await database
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, owner.userId)),
    ).toHaveLength(1)
    expect(
      await database
        .select()
        .from(sessions)
        .where(eq(sessions.userId, owner.userId)),
    ).toHaveLength(1)
    expect(
      await database
        .select()
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, owner.userId)),
    ).toHaveLength(1)

    const [freshProgression] = await database
      .select()
      .from(userProgression)
      .where(eq(userProgression.userId, owner.userId))
    expect(freshProgression).toMatchObject({
      bestStreak: 0,
      currentStreak: 0,
      experiencePoints: 0,
      hunterLevel: 1,
      hunterRank: "E",
    })

    for (const table of [
      tasks,
      gates,
      labels,
      questLabels,
      reminders,
      reminderDeliveries,
      inAppNotifications,
      attachments,
      xpLedger,
      activityEvents,
      timerSessions,
    ]) {
      expect(
        await database
          .select()
          .from(table)
          .where(eq(table.workspaceId, owner.access.workspaceId)),
      ).toHaveLength(0)
    }

    expect(
      await database
        .select()
        .from(tasks)
        .where(eq(tasks.workspaceId, outsider.access.workspaceId)),
    ).toHaveLength(1)
  })

  it("deletes an account that inherited host of a room in another workspace", async () => {
    const original = await createUser(database, "Ada Lovelace")
    const heir = await createUser(database, "Grace Hopper")
    const guest = await createUser(database, "Alan Turing")

    // The heir hosts a room that lives in the original host's workspace and has
    // blocked the guest, which are the two restricting references to the heir.
    const [room] = await database
      .insert(groupStudySessions)
      .values({
        expiresAt: new Date(Date.now() + 3_600_000),
        hostUserId: heir.userId,
        joinCode: randomUUID().slice(0, 8).toUpperCase(),
        subject: "Inherited room",
        workspaceId: original.access.workspaceId,
      })
      .returning({ id: groupStudySessions.id })
    if (!room) throw new Error("room was not created")

    const [guestTimer] = await database
      .insert(timerSessions)
      .values({
        accumulatedMs: 0,
        startedAt: new Date(),
        status: "running",
        subject: "Inherited room",
        updatedAt: new Date(),
        userId: guest.userId,
        workspaceId: guest.access.workspaceId,
      })
      .returning({ id: timerSessions.id })
    if (!guestTimer) throw new Error("timer was not created")
    await database.insert(groupStudyParticipants).values({
      groupSessionId: room.id,
      timerSessionId: guestTimer.id,
      userId: guest.userId,
    })
    await database.insert(groupStudyBlocks).values({
      blockedByUserId: heir.userId,
      groupSessionId: room.id,
      userId: guest.userId,
    })

    await expect(
      deleteUserAndOwnedData(database, heir.userId),
    ).resolves.toBeDefined()

    const [survivor] = await database
      .select({
        hostUserId: groupStudySessions.hostUserId,
        status: groupStudySessions.status,
      })
      .from(groupStudySessions)
      .where(eq(groupStudySessions.id, room.id))
    expect(survivor).toEqual({ hostUserId: guest.userId, status: "active" })
    const [block] = await database
      .select({ blockedByUserId: groupStudyBlocks.blockedByUserId })
      .from(groupStudyBlocks)
      .where(eq(groupStudyBlocks.groupSessionId, room.id))
    expect(block?.blockedByUserId).toBe(guest.userId)
  })

  it("hands over an inherited room when its host resets their account data", async () => {
    const original = await createUser(database, "Original")
    const heir = await createUser(database, "Heir")
    const guest = await createUser(database, "Guest")
    const now = new Date()
    const [room] = await database
      .insert(groupStudySessions)
      .values({
        expiresAt: new Date(now.getTime() + 3_600_000),
        hostUserId: heir.userId,
        joinCode: "RESET123",
        subject: "Inherited study room",
        workspaceId: original.access.workspaceId,
      })
      .returning({ id: groupStudySessions.id })
    if (!room) throw new Error("Room was not created")

    for (const person of [heir, guest]) {
      const [timer] = await database
        .insert(timerSessions)
        .values({
          accumulatedMs: 0,
          lastStartedAt: now,
          startedAt: now,
          status: "running",
          subject: "Inherited study room",
          userId: person.userId,
          workspaceId: person.access.workspaceId,
        })
        .returning({ id: timerSessions.id })
      if (!timer) throw new Error("Timer was not created")
      await database.insert(groupStudyParticipants).values({
        groupSessionId: room.id,
        timerSessionId: timer.id,
        userId: person.userId,
      })
    }

    await expect(
      resetUserContentData(database, heir.access),
    ).resolves.toMatchObject({ changedGroupRoomIds: [room.id] })
    const [survivor] = await database
      .select()
      .from(groupStudySessions)
      .where(eq(groupStudySessions.id, room.id))
    expect(survivor).toMatchObject({
      hostUserId: guest.userId,
      status: "active",
    })
  })

  it("erases the account's OTP and password reset records only", async () => {
    const owner = await createUser(database, "Owner")
    const email = `acct-${owner.userId}@example.com`
    const expiresAt = new Date(Date.now() + 86_400_000)
    await database.insert(verifications).values([
      {
        expiresAt,
        identifier: `email-verification-otp-${email}`,
        value: "otp-hash",
      },
      {
        expiresAt,
        identifier: `change-email-otp-${email}-new@example.com`,
        value: "otp-hash",
      },
      { expiresAt, identifier: "reset-password:legacy", value: owner.userId },
      {
        expiresAt,
        identifier: hashPasswordResetIdentifier("reset-password:new"),
        value: owner.userId,
      },
      {
        expiresAt,
        identifier: "email-verification-otp-another@example.com",
        value: "otp-hash",
      },
    ])

    await deleteUserAndOwnedData(database, owner.userId)
    expect(await database.select().from(verifications)).toMatchObject([
      { identifier: "email-verification-otp-another@example.com" },
    ])
  })

  it("purges the account and every owned record while preserving others", async () => {
    const owner = await createUser(database, "Ada Lovelace")
    const outsider = await createUser(database, "Grace Hopper")
    await seedWorkspaceContent(database, owner.access)

    // The outsider joins a room hosted inside the owner's workspace.
    await database.insert(groupStudySessions).values({
      expiresAt: new Date(Date.now() + 3_600_000),
      hostUserId: owner.userId,
      joinCode: randomUUID().slice(0, 8).toUpperCase(),
      subject: "Purge room",
      workspaceId: owner.access.workspaceId,
    })
    const [room] = await database
      .select({ id: groupStudySessions.id })
      .from(groupStudySessions)
    const [outsiderTimer] = await database
      .insert(timerSessions)
      .values({
        accumulatedMs: 0,
        startedAt: new Date(),
        status: "running",
        subject: "Purge room",
        updatedAt: new Date(),
        userId: outsider.userId,
        workspaceId: outsider.access.workspaceId,
      })
      .returning({ id: timerSessions.id })
    await database.insert(workspaceMembers).values({
      role: "member",
      userId: outsider.userId,
      workspaceId: owner.access.workspaceId,
    })
    if (room && outsiderTimer) {
      await database.insert(groupStudyParticipants).values({
        groupSessionId: room.id,
        timerSessionId: outsiderTimer.id,
        userId: outsider.userId,
      })
    }

    // A second active login must die with the account.
    await database.insert(sessions).values({
      expiresAt: new Date(Date.now() + 86_400_000),
      token: `tok-final-${randomUUID()}`,
      userId: owner.userId,
    })

    const summary = await deleteUserAndOwnedData(database, owner.userId)
    expect(summary.attachmentKeys).toHaveLength(1)
    expect(summary.personalWorkspaceIds).toEqual([owner.access.workspaceId])

    // Every owned record is gone; the outsider's user row remains.
    expect(await database.select().from(users)).toHaveLength(1)
    expect(
      await database
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, owner.access.workspaceId)),
    ).toHaveLength(0)
    for (const table of [
      tasks,
      gates,
      labels,
      questLabels,
      reminders,
      reminderDeliveries,
      inAppNotifications,
      attachments,
      xpLedger,
      activityEvents,
      pushSubscriptions,
      sessions,
      accounts,
      groupStudySessions,
      groupStudyParticipants,
    ]) {
      expect(await database.select().from(table)).toHaveLength(0)
    }

    // Owner-scoped projections die with the account; the survivor keeps theirs.
    expect(
      await database
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, owner.userId)),
    ).toHaveLength(0)
    expect(
      await database
        .select()
        .from(userProgression)
        .where(eq(userProgression.userId, owner.userId)),
    ).toHaveLength(0)

    // The outsider survives with their own workspace and timer intact.
    const survivingUser = await database
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, outsider.userId))
    expect(survivingUser).toHaveLength(1)
    const survivingTimers = await database
      .select({ id: timerSessions.id })
      .from(timerSessions)
      .where(eq(timerSessions.userId, outsider.userId))
    expect(survivingTimers).toHaveLength(1)
    const survivingWorkspaces = await database
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, outsider.access.workspaceId))
    expect(survivingWorkspaces).toHaveLength(1)
  })
})
