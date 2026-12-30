import "server-only"

import { and, asc, desc, eq, inArray, isNull, or, sql } from "drizzle-orm"

import type { Database, DatabaseExecutor } from "@/db/client"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import {
  accounts,
  activityEvents,
  attachments,
  gates,
  groupStudyActivities,
  groupStudyBlocks,
  groupStudyJoinRequests,
  groupStudyParticipants,
  groupStudySessions,
  labels,
  profilePhotos,
  pushSubscriptions,
  questLabels,
  reminders,
  sessions,
  tasks,
  timerSessions,
  userProgression,
  userSettings,
  users,
  workspaceMembers,
  workspaces,
  xpLedger,
} from "@/db/schema"

import {
  accountExportContentNotes,
  accountExportIncludedSections,
  accountExportSecurityExclusions,
} from "./account-export-manifest"

export type AccountExportPayload = Readonly<Record<string, unknown>>

export type AccountExportOptions = Readonly<{
  browserPreferenceConsent?: Readonly<{
    personalization: boolean
    preferences: boolean
  }> | null
  currentSessionId?: string | null
}>

function groupCondition(db: DatabaseExecutor, userId: string) {
  return or(
    eq(groupStudySessions.hostUserId, userId),
    inArray(
      groupStudySessions.id,
      db
        .select({ id: groupStudyParticipants.groupSessionId })
        .from(groupStudyParticipants)
        .where(eq(groupStudyParticipants.userId, userId)),
    ),
  )
}

async function header(
  database: DatabaseExecutor,
  access: AccessContext,
  options: AccountExportOptions,
) {
  const userId = access.userId
  const exportedAt = new Date()
  const [accountRows, profilePhotoRows, settingsRows, pushDeviceRows] =
    await Promise.all([
      database
        .select({
          ageConfirmedAt: users.ageConfirmedAt,
          ageRequirementVersion: users.ageRequirementVersion,
          createdAt: users.createdAt,
          email: users.email,
          emailVerified: users.emailVerified,
          id: users.id,
          image: users.image,
          name: users.name,
          privacyNoticeAcknowledgedAt: users.privacyNoticeAcknowledgedAt,
          privacyNoticeVersion: users.privacyNoticeVersion,
          termsAcceptedAt: users.termsAcceptedAt,
          termsVersion: users.termsVersion,
          twoFactorEnabled: users.twoFactorEnabled,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
      database
        .select({
          byteSize: profilePhotos.byteSize,
          contentType: profilePhotos.contentType,
          createdAt: profilePhotos.createdAt,
          height: profilePhotos.height,
          imageBase64: profilePhotos.imageBase64,
          updatedAt: profilePhotos.updatedAt,
          version: profilePhotos.version,
          width: profilePhotos.width,
        })
        .from(profilePhotos)
        .where(eq(profilePhotos.userId, userId))
        .limit(1),
      database
        .select({
          createdAt: userSettings.createdAt,
          emailRemindersConsentChangedAt:
            userSettings.emailRemindersConsentChangedAt,
          emailRemindersEnabled: userSettings.emailRemindersEnabled,
          onboardingCompletedAt: userSettings.onboardingCompletedAt,
          timezone: userSettings.timezone,
          timezoneConfirmedAt: userSettings.timezoneConfirmedAt,
          todayPromoShownOn: userSettings.todayPromoShownOn,
          updatedAt: userSettings.updatedAt,
        })
        .from(userSettings)
        .where(eq(userSettings.userId, userId))
        .limit(1),
      database
        .select({
          createdAt: pushSubscriptions.createdAt,
          id: pushSubscriptions.id,
          updatedAt: pushSubscriptions.updatedAt,
        })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.userId, userId))
        .orderBy(desc(pushSubscriptions.updatedAt), pushSubscriptions.id)
        .limit(10),
    ])
  const account = accountRows[0] ?? null
  const settings = settingsRows[0] ?? null
  const consentHistory: Array<Record<string, unknown>> = []
  if (account?.termsAcceptedAt) {
    consentHistory.push({
      action: "accepted",
      occurredAt: account.termsAcceptedAt,
      type: "terms_of_service",
      version: account.termsVersion,
    })
  }
  if (account?.privacyNoticeAcknowledgedAt) {
    consentHistory.push({
      action: "acknowledged",
      occurredAt: account.privacyNoticeAcknowledgedAt,
      type: "privacy_notice",
      version: account.privacyNoticeVersion,
    })
  }
  if (account?.ageConfirmedAt) {
    consentHistory.push({
      action: "confirmed",
      occurredAt: account.ageConfirmedAt,
      type: "age_requirement",
      version: account.ageRequirementVersion,
    })
  }
  if (settings) {
    consentHistory.push({
      action: settings.emailRemindersEnabled ? "enabled" : "withdrawn",
      current: true,
      // Never changed since sign-up: the default took effect with the account.
      occurredAt: settings.emailRemindersConsentChangedAt ?? settings.createdAt,
      type: "email_reminders",
    })
  }
  consentHistory.push({
    action: pushDeviceRows.length > 0 ? "enabled" : "not_granted",
    current: true,
    deviceCount: pushDeviceRows.length,
    occurredAt: pushDeviceRows[0]?.updatedAt ?? null,
    type: "web_push_notifications",
  })
  if (options.browserPreferenceConsent) {
    consentHistory.push({
      action: options.browserPreferenceConsent.preferences
        ? "enabled"
        : "withdrawn",
      current: true,
      note: "Current browser snapshot; earlier changes are not retained on the server.",
      occurredAt: null,
      personalization: options.browserPreferenceConsent.personalization,
      recordedAt: exportedAt,
      type: "browser_preferences",
    })
  }

  return {
    exportMetadata: {
      activeWorkspaceId: access.workspaceId,
      contentNotes: accountExportContentNotes,
      exportedAt,
      formatVersion: 2,
      includedSections: accountExportIncludedSections,
      partialSections: [] as string[],
      scope:
        "Account-wide records owned by this account, plus membership and sharing metadata visible to it.",
    },
    profilePhoto: profilePhotoRows[0] ?? null,
    settings,
    consentHistory,
    account,
    securityExclusions: accountExportSecurityExclusions,
  }
}

type Page = (limit: number, offset: number) => PromiseLike<readonly unknown[]>
// Shared allowlist for both formats. Every multi-row query ends in a unique
// key, including records that have identical timestamps.
function pages(
  database: DatabaseExecutor,
  access: AccessContext,
  options: AccountExportOptions,
) {
  const userId = access.userId
  const workspacesPage = (limit: number, offset: number) =>
    database
      .select({
        createdAt: workspaces.createdAt,
        deletedAt: workspaces.deletedAt,
        id: workspaces.id,
        joinedAt: workspaceMembers.joinedAt,
        kind: workspaces.kind,
        membershipDeletedAt: workspaceMembers.deletedAt,
        name: workspaces.name,
        ownerUserId: workspaces.ownerUserId,
        role: workspaceMembers.role,
        slug: workspaces.slug,
        timezone: workspaces.timezone,
        updatedAt: workspaces.updatedAt,
      })
      .from(workspaceMembers)
      .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id))
      .where(eq(workspaceMembers.userId, userId))
      .orderBy(asc(workspaces.createdAt), workspaces.id, workspaceMembers.id)
      .limit(limit)
      .offset(offset)
  return {
    sessions: (limit, offset) =>
      database
        .select({
          createdAt: sessions.createdAt,
          expiresAt: sessions.expiresAt,
          id: sessions.id,
          ipAddress: sessions.ipAddress,
          updatedAt: sessions.updatedAt,
          userAgent: sessions.userAgent,
        })
        .from(sessions)
        .where(eq(sessions.userId, userId))
        .orderBy(desc(sessions.updatedAt), sessions.id)
        .limit(limit)
        .offset(offset)
        .then((rows) =>
          rows.map((row) => ({
            ...row,
            isCurrent: row.id === options.currentSessionId,
          })),
        ),
    tasks: (limit, offset) =>
      database
        .select({
          completedAt: tasks.completedAt,
          createdAt: tasks.createdAt,
          scheduleTimezone: tasks.scheduleTimezone,
          customType: tasks.customType,
          deletedAt: tasks.deletedAt,
          description: tasks.description,
          dueAt: tasks.dueAt,
          effort: tasks.effort,
          effortManual: tasks.effortManual,
          id: tasks.id,
          parentTaskId: tasks.parentTaskId,
          position: tasks.position,
          priority: tasks.priority,
          projectId: tasks.projectId,
          recurrenceOccurrenceAt: tasks.recurrenceOccurrenceAt,
          recurrenceRule: tasks.recurrenceRule,
          recurrenceSequence: tasks.recurrenceSequence,
          recurrenceSeriesId: tasks.recurrenceSeriesId,
          recurrenceTimezone: tasks.recurrenceTimezone,
          startAt: tasks.startAt,
          status: tasks.status,
          taskType: tasks.taskType,
          title: tasks.title,
          typeManual: tasks.typeManual,
          updatedAt: tasks.updatedAt,
          workspaceId: tasks.workspaceId,
          xpReward: tasks.xpReward,
        })
        .from(tasks)
        .where(and(eq(tasks.createdByUserId, userId), isNull(tasks.purgedAt)))
        .orderBy(desc(tasks.createdAt), tasks.id)
        .limit(limit)
        .offset(offset),
    gates: (limit, offset) =>
      database
        .select({
          accentToken: gates.accentToken,
          archivedAt: gates.archivedAt,
          createdAt: gates.createdAt,
          deletedAt: gates.deletedAt,
          description: gates.description,
          id: gates.id,
          name: gates.name,
          position: gates.position,
          updatedAt: gates.updatedAt,
          workspaceId: gates.workspaceId,
        })
        .from(gates)
        .where(eq(gates.createdByUserId, userId))
        .orderBy(desc(gates.createdAt), gates.id)
        .limit(limit)
        .offset(offset),
    labels: (limit, offset) =>
      database
        .select({
          colorToken: labels.colorToken,
          createdAt: labels.createdAt,
          deletedAt: labels.deletedAt,
          id: labels.id,
          name: labels.name,
          updatedAt: labels.updatedAt,
          workspaceId: labels.workspaceId,
        })
        .from(labels)
        .where(eq(labels.createdByUserId, userId))
        .orderBy(asc(labels.name), labels.id)
        .limit(limit)
        .offset(offset),
    taskLabels: (limit, offset) =>
      database
        .select({
          createdAt: questLabels.createdAt,
          labelId: questLabels.labelId,
          taskId: questLabels.questId,
          workspaceId: questLabels.workspaceId,
        })
        .from(questLabels)
        .innerJoin(tasks, eq(questLabels.questId, tasks.id))
        .where(eq(tasks.createdByUserId, userId))
        .orderBy(
          desc(questLabels.createdAt),
          questLabels.questId,
          questLabels.labelId,
        )
        .limit(limit)
        .offset(offset),
    reminders: (limit, offset) =>
      database
        .select({
          attemptCount: reminders.attemptCount,
          channel: reminders.channel,
          createdAt: reminders.createdAt,
          deliveredAt: reminders.deliveredAt,
          heldAt: reminders.heldAt,
          id: reminders.id,
          lastErrorCode: reminders.lastErrorCode,
          remindAt: reminders.remindAt,
          status: reminders.status,
          taskId: reminders.questId,
          timezone: reminders.timezone,
          updatedAt: reminders.updatedAt,
          workspaceId: reminders.workspaceId,
        })
        .from(reminders)
        .where(eq(reminders.userId, userId))
        .orderBy(desc(reminders.createdAt), reminders.id)
        .limit(limit)
        .offset(offset),
    focusSessions: (limit, offset) =>
      database
        .select({
          accumulatedMs: timerSessions.accumulatedMs,
          createdAt: timerSessions.createdAt,
          endedAt: timerSessions.endedAt,
          id: timerSessions.id,
          lastStartedAt: timerSessions.lastStartedAt,
          startedAt: timerSessions.startedAt,
          status: timerSessions.status,
          subject: timerSessions.subject,
          updatedAt: timerSessions.updatedAt,
          workspaceId: timerSessions.workspaceId,
        })
        .from(timerSessions)
        .where(eq(timerSessions.userId, userId))
        .orderBy(desc(timerSessions.startedAt), timerSessions.id)
        .limit(limit)
        .offset(offset),
    progression: (limit, offset) =>
      database
        .select({
          bestStreak: userProgression.bestStreak,
          createdAt: userProgression.createdAt,
          currentStreak: userProgression.currentStreak,
          experiencePoints: userProgression.experiencePoints,
          hunterLevel: userProgression.hunterLevel,
          hunterRank: userProgression.hunterRank,
          lastClearedLocalDate: userProgression.lastClearedLocalDate,
          updatedAt: userProgression.updatedAt,
          workspaceId: userProgression.workspaceId,
        })
        .from(userProgression)
        .where(eq(userProgression.userId, userId))
        .orderBy(asc(userProgression.createdAt), userProgression.workspaceId)
        .limit(limit)
        .offset(offset),
    xpLedger: (limit, offset) =>
      database
        .select({
          createdAt: xpLedger.createdAt,
          penaltyReversedAt: xpLedger.penaltyReversedAt,
          penaltyRefund: xpLedger.penaltyRefund,
          earnedForLocalDate: xpLedger.earnedForLocalDate,
          id: xpLedger.id,
          questId: xpLedger.questId,
          reason: xpLedger.reason,
          reversesLedgerEntryId: xpLedger.reversesLedgerEntryId,
          workspaceId: xpLedger.workspaceId,
          xpDelta: xpLedger.xpDelta,
        })
        .from(xpLedger)
        .where(eq(xpLedger.userId, userId))
        .orderBy(desc(xpLedger.createdAt), xpLedger.id)
        .limit(limit)
        .offset(offset),
    activityEvents: (limit, offset) =>
      database
        .select({
          createdAt: activityEvents.createdAt,
          eventType: activityEvents.eventType,
          id: activityEvents.id,
          occurredAt: activityEvents.occurredAt,
          payload: sql<typeof activityEvents.$inferSelect.payload>`
          case when ${activityEvents.subjectType} = 'quest'
            and (${tasks.id} is null or ${tasks.purgedAt} is not null)
          then jsonb_set(${activityEvents.payload}, '{questTitle}', to_jsonb('Deleted task'::text))
          else ${activityEvents.payload} end
        `,
          subjectId: activityEvents.subjectId,
          subjectType: activityEvents.subjectType,
          workspaceId: activityEvents.workspaceId,
        })
        .from(activityEvents)
        .leftJoin(
          tasks,
          and(
            eq(tasks.id, activityEvents.subjectId),
            eq(tasks.workspaceId, activityEvents.workspaceId),
          ),
        )
        .where(eq(activityEvents.actorUserId, userId))
        .orderBy(desc(activityEvents.occurredAt), activityEvents.id)
        .limit(limit)
        .offset(offset),
    attachments: (limit, offset) =>
      database
        .select({
          byteSize: attachments.byteSize,
          contentType: attachments.contentType,
          createdAt: attachments.createdAt,
          deletedAt: attachments.deletedAt,
          displayName: attachments.displayName,
          expectedByteSize: attachments.expectedByteSize,
          id: attachments.id,
          questId: attachments.questId,
          readyAt: attachments.readyAt,
          status: attachments.status,
          updatedAt: attachments.updatedAt,
          workspaceId: attachments.workspaceId,
        })
        .from(attachments)
        .where(eq(attachments.uploadedByUserId, userId))
        .orderBy(desc(attachments.createdAt), attachments.id)
        .limit(limit)
        .offset(offset),
    sharedGroups: (limit, offset) =>
      database
        .select({
          createdAt: groupStudySessions.createdAt,
          endedAt: groupStudySessions.endedAt,
          expiresAt: groupStudySessions.expiresAt,
          hostUserId: groupStudySessions.hostUserId,
          id: groupStudySessions.id,
          joinLocked: groupStudySessions.joinLocked,
          name: groupStudySessions.name,
          participantLimit: groupStudySessions.participantLimit,
          status: groupStudySessions.status,
          subject: groupStudySessions.subject,
          updatedAt: groupStudySessions.updatedAt,
          workspaceId: groupStudySessions.workspaceId,
        })
        .from(groupStudySessions)
        .where(groupCondition(database, userId))
        .orderBy(desc(groupStudySessions.createdAt), groupStudySessions.id)
        .limit(limit)
        .offset(offset)
        .then((rows) =>
          rows.map(({ hostUserId, ...row }) => ({
            ...row,
            hostedByAccount: hostUserId === userId,
            joinCodeIncluded: false,
          })),
        ),
    sharedGroupParticipations: (limit, offset) =>
      database
        .select({
          createdAt: groupStudyParticipants.createdAt,
          groupSessionId: groupStudyParticipants.groupSessionId,
          joinedAt: groupStudyParticipants.joinedAt,
          leftAt: groupStudyParticipants.leftAt,
          timerSessionId: groupStudyParticipants.timerSessionId,
          updatedAt: groupStudyParticipants.updatedAt,
        })
        .from(groupStudyParticipants)
        .where(eq(groupStudyParticipants.userId, userId))
        .orderBy(
          desc(groupStudyParticipants.joinedAt),
          groupStudyParticipants.id,
        )
        .limit(limit)
        .offset(offset),
    sharedGroupActivity: (limit, offset) =>
      database
        .select({
          action: groupStudyActivities.action,
          groupSessionId: groupStudyActivities.groupSessionId,
          occurredAt: groupStudyActivities.occurredAt,
          timerElapsedMs: groupStudyActivities.timerElapsedMs,
        })
        .from(groupStudyActivities)
        .where(eq(groupStudyActivities.userId, userId))
        .orderBy(desc(groupStudyActivities.occurredAt), groupStudyActivities.id)
        .limit(limit)
        .offset(offset),
    sharedGroupJoinRequests: (limit, offset) =>
      database
        .select({
          createdAt: groupStudyJoinRequests.createdAt,
          groupSessionId: groupStudyJoinRequests.groupSessionId,
          id: groupStudyJoinRequests.id,
          status: groupStudyJoinRequests.status,
          updatedAt: groupStudyJoinRequests.updatedAt,
        })
        .from(groupStudyJoinRequests)
        .where(eq(groupStudyJoinRequests.userId, userId))
        .orderBy(
          desc(groupStudyJoinRequests.createdAt),
          groupStudyJoinRequests.id,
        )
        .limit(limit)
        .offset(offset),
    sharedGroupBlocks: (limit, offset) =>
      database
        .select({
          blockedAt: groupStudyBlocks.blockedAt,
          groupSessionId: groupStudyBlocks.groupSessionId,
        })
        .from(groupStudyBlocks)
        .where(eq(groupStudyBlocks.userId, userId))
        .orderBy(
          desc(groupStudyBlocks.blockedAt),
          groupStudyBlocks.groupSessionId,
        )
        .limit(limit)
        .offset(offset),
    connectedSignInMethods: (limit, offset) =>
      database
        .select({
          accountId: accounts.accountId,
          createdAt: accounts.createdAt,
          providerId: accounts.providerId,
          updatedAt: accounts.updatedAt,
        })
        .from(accounts)
        .where(eq(accounts.userId, userId))
        .orderBy(asc(accounts.createdAt), accounts.id)
        .limit(limit)
        .offset(offset),

    workspaces: (limit, offset) =>
      workspacesPage(limit, offset).then((rows) =>
        rows.map(({ ownerUserId, ...row }) => ({
          ...row,
          ownedByAccount: ownerUserId === userId,
        })),
      ),
    workspaceMemberships: (limit, offset) =>
      workspacesPage(limit, offset).then((rows) =>
        rows.map((row) => ({
          joinedAt: row.joinedAt,
          membershipDeletedAt: row.membershipDeletedAt,
          role: row.role,
          workspaceId: row.id,
          workspaceKind: row.kind,
          workspaceName: row.name,
        })),
      ),
  } satisfies Record<string, Page>
}

export async function accountExportSummary(
  database: Database,
  access: AccessContext,
  options: AccountExportOptions,
) {
  const id = access.userId
  const [info, taskCount, sessionCount, workspaceCount, groupCount] =
    await Promise.all([
      header(database, access, options),
      database.$count(
        tasks,
        and(eq(tasks.createdByUserId, id), isNull(tasks.purgedAt)),
      ),
      database.$count(sessions, eq(sessions.userId, id)),
      database.$count(workspaceMembers, eq(workspaceMembers.userId, id)),
      database.$count(groupStudySessions, groupCondition(database, id)),
    ])
  return {
    tasks: taskCount,
    sessions: sessionCount,
    workspaces: workspaceCount,
    sharedGroups: groupCount,
    consentRecords: info.consentHistory.length,
  }
}

// The optional PDF remains a bounded summary. It never supplies JSON data.
const EXPORT_LIMITS = {
  activityEvents: 1_000,
  attachments: 2_000,
  focusSessions: 2_000,
  sharedGroupActivity: 2_000,
  tasks: 5_000,
  xpLedger: 2_000,
} as const

export async function buildAccountExport(
  database: Database,
  access: AccessContext,
  options: AccountExportOptions = {},
): Promise<
  AccountExportPayload & { exportMetadata: { partialSections: string[] } }
> {
  const info = await header(database, access, options)
  const rows: Record<string, readonly unknown[]> = {}
  const limits: Record<string, number> = EXPORT_LIMITS
  for (const [name, read] of Object.entries(pages(database, access, options))) {
    const cap = limits[name] ?? 1000
    const page = await read(cap + 1, 0)
    if (page.length > cap) info.exportMetadata.partialSections.push(name)
    rows[name] = page.slice(0, cap)
  }
  const {
    connectedSignInMethods,
    workspaceMemberships,
    sharedGroupBlocks,
    sharedGroupJoinRequests,
    ...sections
  } = rows
  return {
    ...info,
    ...sections,
    account: info.account ? { ...info.account, connectedSignInMethods } : null,
    sharingInformation: {
      workspaceMemberships,
      sharedGroupBlocks,
      sharedGroupJoinRequests,
    },
  }
}

export function streamAccountExport(
  database: Database,
  access: AccessContext,
  options: AccountExportOptions = {},
  signal?: AbortSignal,
) {
  const { writable, readable } = new TransformStream<Uint8Array>()
  const writer = writable.getWriter()
  const encoder = new TextEncoder()
  const stop = () => {
    void writer.abort(new Error("Export interrupted")).catch(() => {})
  }
  const timer = setTimeout(stop, 120_000)
  signal?.addEventListener("abort", stop, { once: true })
  const write = (value: string) => writer.write(encoder.encode(value))
  async function array(name: string, read: Page, first = false) {
    await write(`${first ? "" : ","}${JSON.stringify(name)}:[`)
    const size = 250
    for (let offset = 0; ; offset += size) {
      signal?.throwIfAborted()
      const batch = await read(size, offset)
      if (batch.length)
        await write((offset ? "," : "") + JSON.stringify(batch).slice(1, -1))
      if (batch.length < size) break
    }
    await write("]")
  }
  // A slow consumer applies backpressure before another page is read.
  // Only a successful commit can produce the final closing brace.
  void database
    .transaction(
      async (tx) => {
        signal?.throwIfAborted()
        await tx.execute(sql`set local statement_timeout = '15s'`)
        const { account, ...info } = await header(tx, access, options)
        const {
          connectedSignInMethods,
          workspaceMemberships,
          sharedGroupBlocks,
          sharedGroupJoinRequests,
          ...sections
        } = pages(tx, access, options)
        await write(JSON.stringify(info).slice(0, -1) + ',"account":')
        if (account) {
          await write(JSON.stringify(account).slice(0, -1))
          await array("connectedSignInMethods", connectedSignInMethods)
          await write("}")
        } else await write("null")
        for (const [key, read] of Object.entries(sections))
          await array(key, read)
        await write(',"sharingInformation":{')
        await array("workspaceMemberships", workspaceMemberships, true)
        await array("sharedGroupBlocks", sharedGroupBlocks)
        await array("sharedGroupJoinRequests", sharedGroupJoinRequests)
        await write("}")
      },
      { isolationLevel: "repeatable read", accessMode: "read only" },
    )
    .then(async () => {
      await write("}")
      await writer.close()
    })
    .catch(stop)
    .finally(() => {
      clearTimeout(timer)
      signal?.removeEventListener("abort", stop)
    })
  return readable
}
