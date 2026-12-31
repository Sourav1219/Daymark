// @vitest-environment node

import { randomUUID } from "node:crypto"

import { and, eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import { createDatabase, type Database } from "@/db/client"
import {
  activityEvents,
  gates,
  groupStudyActivities,
  groupStudyJoinRequests,
  groupStudyParticipants,
  groupStudySessions,
  labels,
  questLabels,
  tasks,
  timerSessions,
  users,
  workspaceMembers,
  workspaces,
} from "@/db/schema"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import {
  createGroupStudySession,
  joinGroupStudySession,
  moderateGroupStudyParticipant,
  regenerateGroupStudyJoinCode,
  respondToJoinRequest,
  setGroupStudyJoinLocked,
  updateGroupStudySettings,
} from "@/features/timer/mutations/group-study-mutation-service"
import {
  pauseTimer,
  resumeSuspendedTimer,
  resumeTimer,
  startTimer,
  stopTimer,
  suspendActiveTimer,
} from "@/features/timer/mutations/timer-mutation-service"
import { getTimerDashboard } from "@/features/timer/queries/timer-query-service"
import { listDailyStudySummaryRecords } from "@/features/timer/repositories/timer-repository"
import {
  findGroupStudySessionRecord,
  findGroupStudyPollSnapshot,
  findPendingJoinRequestsForRoom,
  findStaleParticipants,
  lockStaleParticipant,
  updateActiveParticipantHeartbeat,
} from "@/features/timer/repositories/group-study-repository"
import { provisionPersonalWorkspace } from "@/features/workspaces/application/provision-personal-workspace"
import { findWorkspaceAccess } from "@/features/workspaces/infrastructure/workspace-access-repository"
import { clearReminderFixtures } from "@/test/clear-reminder-fixtures"

const testDatabaseUrl = process.env.TEST_DATABASE_URL
const integrationDescribe = testDatabaseUrl
  ? describe.sequential
  : describe.skip

async function createMember(
  database: Database,
  name: string,
  workspaceId?: string,
): Promise<AccessContext> {
  const userId = randomUUID()
  await database.insert(users).values({
    email: `group-${userId}@example.com`,
    id: userId,
    name,
  })
  const authorizedWorkspaceId =
    workspaceId ??
    (await provisionPersonalWorkspace(database, {
      id: userId,
      name,
    }))
  if (workspaceId) {
    await database.insert(workspaceMembers).values({
      role: "member",
      userId,
      workspaceId,
    })
  }
  const access = await findWorkspaceAccess(database, {
    userId,
    workspaceId: authorizedWorkspaceId,
  })
  if (!access) throw new Error("Expected Group Study workspace access")
  return access
}

integrationDescribe("Group Study timer isolation", () => {
  const dashboardAt = new Date("2026-08-20T12:00:00.000Z")
  let database: Database
  let first: AccessContext
  let second: AccessContext

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error("TEST_DATABASE_URL is required for integration tests")
    }
    database = createDatabase(testDatabaseUrl)
  })

  beforeEach(async () => {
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
    first = await createMember(database, "Ada Lovelace")
    second = await createMember(database, "Grace Hopper")
  })

  afterAll(async () => {
    if (database) await database.$client.end({ timeout: 2 })
  })

  it("pauses a timer on page exit and resumes it seamlessly after a reload", async () => {
    const startedAt = new Date("2026-08-20T10:00:00.000Z")
    const exitAt = new Date("2026-08-20T10:10:00.000Z")
    const started = await startTimer(database, first, "Reading", startedAt)

    const suspended = await suspendActiveTimer(
      database,
      first,
      started.id,
      exitAt,
    )
    expect(suspended).toMatchObject({
      accumulatedMs: 10 * 60_000,
      lastStartedAt: null,
      status: "paused",
    })
    // A second exit beacon for the same tab is a no-op.
    await expect(
      suspendActiveTimer(database, first, started.id, exitAt),
    ).resolves.toBeNull()

    const resumed = await resumeSuspendedTimer(
      database,
      first,
      started.id,
      new Date(exitAt.getTime() + 3_000),
    )
    expect(resumed).toEqual({
      outcome: "resumed",
      completionAt: new Date("2026-08-20T10:25:00.000Z").getTime(),
    })
    const [row] = await database
      .select()
      .from(timerSessions)
      .where(eq(timerSessions.id, started.id))
    expect(row).toMatchObject({
      accumulatedMs: 10 * 60_000,
      lastStartedAt: exitAt,
      status: "running",
    })

    // A timer paused long ago is never picked back up behind the user's back.
    const pausedAgain = await suspendActiveTimer(
      database,
      first,
      started.id,
      new Date("2026-08-20T11:00:00.000Z"),
    )
    expect(pausedAgain?.status).toBe("paused")
    await expect(
      resumeSuspendedTimer(
        database,
        first,
        started.id,
        new Date("2026-08-20T12:00:00.000Z"),
      ),
    ).resolves.toEqual({ outcome: "skipped" })
  })

  it("keeps a manual pause on reload and counts only active time across midnight", async () => {
    const startedAt = new Date("2026-08-20T23:50:00Z")
    const started = await startTimer(
      database,
      first,
      "Night reading",
      startedAt,
      {
        mode: "stopwatch",
        durationMinutes: 0,
      },
    )
    const paused = await pauseTimer(
      database,
      first,
      {
        expectedVersion: started.version,
        sessionId: started.id,
      },
      new Date("2026-08-20T23:55:00Z"),
    )
    await expect(
      resumeSuspendedTimer(
        database,
        first,
        started.id,
        new Date("2026-08-20T23:55:30Z"),
      ),
    ).resolves.toEqual({ outcome: "skipped" })
    await expect(
      getTimerDashboard(first, database, startedAt),
    ).resolves.toMatchObject({
      activeSession: {
        mode: "stopwatch",
        durationMinutes: 0,
        status: "paused",
      },
    })
    const resumed = await resumeTimer(
      database,
      first,
      {
        expectedVersion: paused.version,
        sessionId: started.id,
      },
      new Date("2026-08-21T00:15:00Z"),
    )
    await stopTimer(
      database,
      first,
      {
        expectedVersion: resumed.version,
        sessionId: started.id,
      },
      new Date("2026-08-21T00:25:00Z"),
    )

    expect(
      (
        await getTimerDashboard(
          first,
          database,
          new Date("2026-08-21T01:00:00Z"),
        )
      ).totalCompletedMs,
    ).toBe(600_000)
    expect(
      (
        await getTimerDashboard(
          first,
          database,
          new Date("2026-08-20T23:59:59Z"),
        )
      ).totalCompletedMs,
    ).toBe(300_000)
    await expect(
      listDailyStudySummaryRecords(database, first, "UTC", startedAt),
    ).resolves.toEqual([
      { localDate: "2026-08-21", sessionCount: 1, totalMs: 600_000 },
      { localDate: "2026-08-20", sessionCount: 0, totalMs: 300_000 },
    ])
    await expect(
      listDailyStudySummaryRecords(database, first, "Asia/Calcutta", startedAt),
    ).resolves.toEqual([
      { localDate: "2026-08-21", sessionCount: 1, totalMs: 900_000 },
    ])
  })

  it("rechecks a stale participant after a heartbeat", async () => {
    await createGroupStudySession(
      database,
      first,
      { name: "Study", subject: "Science", participantLimit: 4 },
      new Date(Date.now() - 3600000),
    )
    const cutoff = new Date(Date.now() - 60_000)
    const [stale] = await findStaleParticipants(database, cutoff)
    if (!stale) throw new Error("Missing stale participant")
    await updateActiveParticipantHeartbeat(database, first)
    expect(
      await database.transaction((tx) =>
        lockStaleParticipant(tx, stale.id, cutoff),
      ),
    ).toBe(false)
  })

  it("keeps participant timers independent and closes after the final leave", async () => {
    const startedAt = new Date("2026-08-20T10:00:00.000Z")
    const created = await createGroupStudySession(
      database,
      first,
      {
        name: "Compiler crew",
        participantLimit: 8,
        subject: "Compiler design",
      },
      startedAt,
    )
    const joinedRaw = await joinGroupStudySession(
      database,
      second,
      created.joinCode,
      new Date("2026-08-20T10:00:01.000Z"),
    )
    if (joinedRaw.status !== "joined")
      throw new Error("Expected joined, got pending")
    const joined = joinedRaw

    const { sharedSession: room } = await getTimerDashboard(
      first,
      database,
      dashboardAt,
    )
    expect(room).toMatchObject({
      joinCode: created.joinCode,
      name: "Compiler crew",
      participants: [{ name: "Ada Lovelace" }, { name: "Grace Hopper" }],
    })
    expect(room?.activities.length).toBeGreaterThan(0)
    await expect(
      findGroupStudyPollSnapshot(database, second, created.roomId),
    ).resolves.toMatchObject({
      activityCount: room?.activities.length,
      participantCount: 2,
      joinRequestCount: 0,
      version: room?.version,
    })

    const paused = await pauseTimer(
      database,
      first,
      {
        expectedVersion: created.timerVersion,
        sessionId: created.timerSessionId,
      },
      new Date("2026-08-20T10:00:05.000Z"),
    )
    expect(paused).toMatchObject({ accumulatedMs: 5_000, status: "paused" })

    const secondWhileFirstPaused = await getTimerDashboard(
      second,
      database,
      dashboardAt,
    )
    expect(secondWhileFirstPaused.activeSession?.status).toBe("running")
    expect(
      secondWhileFirstPaused.sharedSession?.participants.find(
        (participant) => participant.userId === first.userId,
      )?.status,
    ).toBe("paused")
    expect(secondWhileFirstPaused.sharedSession?.activities[0]).toMatchObject({
      action: "paused",
      name: "Ada Lovelace",
      occurredAt: "2026-08-20T10:00:05.000Z",
    })

    const resumed = await resumeTimer(
      database,
      first,
      { expectedVersion: paused.version, sessionId: paused.id },
      new Date("2026-08-20T10:00:07.000Z"),
    )
    expect(resumed).toMatchObject({ accumulatedMs: 5_000, status: "running" })

    const firstStopped = await stopTimer(
      database,
      first,
      { expectedVersion: resumed.version, sessionId: resumed.id },
      new Date("2026-08-20T10:00:09.000Z"),
    )
    expect(firstStopped).toMatchObject({
      accumulatedMs: 7_000,
      status: "completed",
    })
    const firstAfterLeave = await getTimerDashboard(
      first,
      database,
      dashboardAt,
    )
    expect(firstAfterLeave.sharedSession).toBeNull()
    expect(firstAfterLeave.sharedHistory[0]).toMatchObject({
      subject: "Compiler design",
    })
    expect(firstAfterLeave.sharedHistory[0]?.activities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "paused", name: "Ada Lovelace" }),
        expect.objectContaining({ action: "resumed", name: "Ada Lovelace" }),
        expect.objectContaining({ action: "left", name: "Ada Lovelace" }),
      ]),
    )

    const roomForSecond = (
      await getTimerDashboard(second, database, dashboardAt)
    ).sharedSession
    expect(roomForSecond?.participants).toHaveLength(1)
    expect(roomForSecond?.participants[0]?.name).toBe("Grace Hopper")
    expect(roomForSecond?.activities[0]).toMatchObject({
      action: "left",
      name: "Ada Lovelace",
    })
    await expect(
      setGroupStudyJoinLocked(database, first, {
        joinLocked: true,
        roomId: created.roomId,
      }),
    ).rejects.toThrow("Only the room host can change Group Study controls")
    await expect(
      setGroupStudyJoinLocked(database, second, {
        joinLocked: true,
        roomId: created.roomId,
      }),
    ).resolves.toMatchObject({ joinLocked: true })

    await stopTimer(
      database,
      second,
      {
        expectedVersion: joined.timerVersion,
        sessionId: joined.timerSessionId,
      },
      new Date("2026-08-20T10:00:11.000Z"),
    )

    await expect(
      getTimerDashboard(second, database, dashboardAt),
    ).resolves.toMatchObject({
      activeSession: null,
      sharedHistory: [
        {
          durationMs: 11_000,
          name: "Compiler crew",
          participants: [
            { name: "Ada Lovelace", totalMs: 7_000 },
            { name: "Grace Hopper", totalMs: 10_000 },
          ],
          totalFocusMs: 17_000,
        },
      ],
      sharedSession: null,
    })
    await expect(
      database
        .select({ status: groupStudySessions.status })
        .from(groupStudySessions)
        .where(eq(groupStudySessions.id, created.roomId)),
    ).resolves.toEqual([{ status: "closed" }])
    await expect(database.select().from(activityEvents)).resolves.toHaveLength(
      0,
    )
  })

  it("enforces host controls, room capacity, regenerated codes, and blocks", async () => {
    const third = await createMember(database, "Katherine Johnson")
    const startedAt = new Date("2026-08-20T10:00:00.000Z")
    const created = await createGroupStudySession(
      database,
      first,
      {
        name: "Systems lab",
        participantLimit: 2,
        subject: "Operating systems",
      },
      startedAt,
    )
    await joinGroupStudySession(
      database,
      second,
      created.joinCode,
      new Date("2026-08-20T10:00:01.000Z"),
    )

    await expect(
      joinGroupStudySession(
        database,
        third,
        created.joinCode,
        new Date("2026-08-20T10:00:02.000Z"),
      ),
    ).rejects.toThrow("participant limit")
    await expect(
      setGroupStudyJoinLocked(database, second, {
        joinLocked: true,
        roomId: created.roomId,
      }),
    ).rejects.toThrow("Only the room host can change Group Study controls")

    await updateGroupStudySettings(database, first, {
      name: "Systems sprint",
      participantLimit: 3,
      roomId: created.roomId,
      subject: "Kernel scheduling",
    })
    await setGroupStudyJoinLocked(database, first, {
      joinLocked: true,
      roomId: created.roomId,
    })
    // A locked room converts an unapproved join into a pending request.
    await expect(
      joinGroupStudySession(
        database,
        third,
        created.joinCode,
        new Date("2026-08-20T10:00:03.000Z"),
      ),
    ).resolves.toMatchObject({ status: "pending", roomId: created.roomId })
    await setGroupStudyJoinLocked(database, first, {
      joinLocked: false,
      roomId: created.roomId,
    })

    const regenerated = await regenerateGroupStudyJoinCode(
      database,
      first,
      created.roomId,
    )
    expect(regenerated.joinCode).not.toBe(created.joinCode)
    await expect(
      joinGroupStudySession(
        database,
        third,
        created.joinCode,
        new Date("2026-08-20T10:00:04.000Z"),
      ),
    ).rejects.toThrow("not active")
    await joinGroupStudySession(
      database,
      third,
      regenerated.joinCode,
      new Date("2026-08-20T10:00:05.000Z"),
    )

    const active = (await getTimerDashboard(first, database, dashboardAt))
      .sharedSession
    const secondParticipant = active?.participants.find(
      (participant) => participant.userId === second.userId,
    )
    const thirdParticipant = active?.participants.find(
      (participant) => participant.userId === third.userId,
    )
    expect(active).toMatchObject({
      isHost: true,
      joinLocked: false,
      name: "Systems sprint",
      participantLimit: 3,
      subject: "Kernel scheduling",
    })
    if (!secondParticipant || !thirdParticipant) {
      throw new Error("Expected both joined participants")
    }

    await moderateGroupStudyParticipant(database, first, {
      action: "blocked",
      participantId: secondParticipant.id,
      roomId: created.roomId,
    })
    await expect(
      joinGroupStudySession(
        database,
        second,
        regenerated.joinCode,
        new Date("2026-08-20T10:00:06.000Z"),
      ),
    ).rejects.toThrow("blocked from this Group Study room")

    await moderateGroupStudyParticipant(database, first, {
      action: "removed",
      participantId: thirdParticipant.id,
      roomId: created.roomId,
    })
    await expect(
      joinGroupStudySession(
        database,
        third,
        regenerated.joinCode,
        new Date("2026-08-20T10:00:07.000Z"),
      ),
    ).resolves.toMatchObject({ roomId: created.roomId })

    const roomAfterModeration = (
      await getTimerDashboard(first, database, dashboardAt)
    ).sharedSession
    expect(roomAfterModeration?.activities).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "blocked", name: "Grace Hopper" }),
        expect.objectContaining({
          action: "removed",
          name: "Katherine Johnson",
        }),
      ]),
    )
  })

  it("does not wait for approval after the host closes the room", async () => {
    const room = await createGroupStudySession(
      database,
      first,
      { name: "Study", subject: "Math", participantLimit: 2 },
      dashboardAt,
    )
    await setGroupStudyJoinLocked(database, first, {
      joinLocked: true,
      roomId: room.roomId,
    })
    await joinGroupStudySession(database, second, room.joinCode, dashboardAt)
    expect(
      (await getTimerDashboard(second, database, dashboardAt))
        .pendingJoinRequest,
    ).toBeTruthy()
    await stopTimer(
      database,
      first,
      { sessionId: room.timerSessionId, expectedVersion: room.timerVersion },
      new Date(dashboardAt.getTime() + 60_000),
    )
    expect(
      (await getTimerDashboard(second, database, dashboardAt))
        .pendingJoinRequest,
    ).toBeNull()
  })

  it("completes a locked-room approval end to end and consumes the grant once", async () => {
    const startedAt = new Date("2026-08-20T11:00:00.000Z")
    const created = await createGroupStudySession(
      database,
      first,
      {
        name: "Locked seminar",
        participantLimit: 5,
        subject: "Distributed systems",
      },
      startedAt,
    )
    await setGroupStudyJoinLocked(database, first, {
      joinLocked: true,
      roomId: created.roomId,
    })

    // Joining a locked room without approval queues a pending request.
    await expect(
      joinGroupStudySession(
        database,
        second,
        created.joinCode,
        new Date("2026-08-20T11:00:01.000Z"),
      ),
    ).resolves.toMatchObject({ status: "pending", roomId: created.roomId })
    await expect(
      findGroupStudyPollSnapshot(database, first, created.roomId),
    ).resolves.toMatchObject({
      joinRequestCount: 1,
      participantCount: 1,
    })
    await expect(
      findGroupStudyPollSnapshot(database, second, created.roomId),
    ).resolves.toBeNull()
    // The latest request is still pending, so no duplicate is created.
    await expect(
      joinGroupStudySession(
        database,
        second,
        created.joinCode,
        new Date("2026-08-20T11:00:02.000Z"),
      ),
    ).resolves.toMatchObject({ status: "pending" })

    const requests = await findPendingJoinRequestsForRoom(
      database,
      created.roomId,
    )
    const request = requests.find(
      (candidate) => candidate.userId === second.userId,
    )
    if (!request) throw new Error("Expected a pending join request")

    await respondToJoinRequest(database, first, {
      action: "approve",
      requestId: request.id,
      roomId: created.roomId,
    })

    // The approved participant can now complete the join.
    const joined = await joinGroupStudySession(
      database,
      second,
      created.joinCode,
      new Date("2026-08-20T11:00:03.000Z"),
    )
    expect(joined.status).toBe("joined")

    // The grant was consumed inside the joining transaction.
    const [consumed] = await database
      .select()
      .from(groupStudyJoinRequests)
      .where(eq(groupStudyJoinRequests.id, request.id))
    expect(consumed).toBeUndefined()

    // Pending approvals appear on the host's dashboard only.
    const third = await createMember(database, "Katherine Johnson")
    await joinGroupStudySession(
      database,
      third,
      created.joinCode,
      new Date("2026-08-20T11:00:04.000Z"),
    )
    await expect(
      findGroupStudyPollSnapshot(database, first, created.roomId),
    ).resolves.toMatchObject({ joinRequestCount: 1, participantCount: 2 })
    await expect(
      findGroupStudyPollSnapshot(database, second, created.roomId),
    ).resolves.toMatchObject({ joinRequestCount: 0, participantCount: 2 })

    // A participant cannot replay the flow to start a second timer. The
    // active-timer guard runs before the participation guard.
    await expect(
      joinGroupStudySession(
        database,
        second,
        created.joinCode,
        new Date("2026-08-20T11:00:04.000Z"),
      ),
    ).rejects.toThrow("Finish your current timer")
  })

  it("uses the join code as a cross-workspace grant without exposing the room by id", async () => {
    const outsider = await createMember(database, "Margaret Hamilton")
    const created = await createGroupStudySession(
      database,
      first,
      {
        name: "Workspace room",
        participantLimit: 8,
        subject: "Authorization boundaries",
      },
      new Date("2026-08-20T10:00:00.000Z"),
    )

    await expect(
      getTimerDashboard(outsider, database, dashboardAt),
    ).resolves.toMatchObject({ activeSession: null, sharedSession: null })
    await expect(
      findGroupStudySessionRecord(database, outsider, created.roomId),
    ).resolves.toBeNull()

    await expect(
      joinGroupStudySession(
        database,
        outsider,
        created.joinCode,
        new Date("2026-08-20T10:00:01.000Z"),
      ),
    ).resolves.toMatchObject({ roomId: created.roomId })
    await expect(
      getTimerDashboard(outsider, database, dashboardAt),
    ).resolves.toMatchObject({
      sharedSession: {
        id: created.roomId,
        participants: [{ name: "Ada Lovelace" }, { name: "Margaret Hamilton" }],
      },
    })
  })

  it("rejects a stale access context after workspace membership is revoked", async () => {
    const created = await createGroupStudySession(database, first, {
      name: "Revocation room",
      participantLimit: 8,
      subject: "Authorization lifecycle",
    })

    await database
      .update(workspaceMembers)
      .set({ deletedAt: new Date("2026-08-20T10:05:00.000Z") })
      .where(
        and(
          eq(workspaceMembers.userId, first.userId),
          eq(workspaceMembers.workspaceId, first.workspaceId),
        ),
      )

    await expect(
      getTimerDashboard(first, database, dashboardAt),
    ).resolves.toMatchObject({ activeSession: null, sharedSession: null })
    await expect(
      setGroupStudyJoinLocked(database, first, {
        joinLocked: true,
        roomId: created.roomId,
      }),
    ).rejects.toThrow("Workspace access is no longer active")
  })
})
