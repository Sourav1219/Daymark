import "server-only"

import { and, eq, inArray, ne, or, sql } from "drizzle-orm"

import type { Database } from "@/db/client"
import {
  activityEvents,
  attachments,
  gates,
  groupStudyBlocks,
  groupStudyParticipants,
  groupStudySessions,
  inAppNotifications,
  labels,
  pushSubscriptions,
  questLabels,
  reminderDeliveries,
  reminders,
  tasks,
  timerSessions,
  userProgression,
  users,
  workspaces,
  xpLedger,
} from "@/db/schema"
import { deleteAccountVerifications } from "@/features/authentication/repositories/verification-retention-repository"
import { queueAttachmentErasures } from "@/features/attachments/mutations/attachment-erasure-service"

export type AccountPurgeSummary = Readonly<{
  attachmentKeys: readonly string[]
  personalWorkspaceIds: readonly string[]
}>

/**
 * Deletes the user together with every owned domain record in one
 * transaction. The order respects the restrict-style foreign keys: group
 * study participation is removed before timer sessions, hosted rooms before
 * the user, workspace content before the workspace, and the workspace before
 * the user row. Attachment storage keys are returned so the caller can remove
 * private R2 objects after the database commit.
 */
export async function deleteUserAndOwnedData(
  database: Database,
  userId: string,
): Promise<AccountPurgeSummary> {
  return database.transaction(async (transaction) => {
    // Fetch the email upfront so we can purge matching verification rows
    // before the user row (and its cascade) is removed.
    const [userRow] = await transaction
      .select({ email: users.email })
      .from(users)
      .where(eq(users.id, userId))

    const ownedWorkspaces = await transaction
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.ownerUserId, userId))
    const personalWorkspaceIds = ownedWorkspaces.map(
      (workspace) => workspace.id,
    )

    // Participation rows pin timer sessions; remove them first, including
    // memberships in rooms hosted by other users.
    await transaction
      .delete(groupStudyParticipants)
      .where(eq(groupStudyParticipants.userId, userId))

    // Hosted rooms restrict user deletion; removing them cascades the
    // remaining room participants, activities, blocks, and join requests.
    if (personalWorkspaceIds.length > 0) {
      await transaction
        .delete(groupStudySessions)
        .where(inArray(groupStudySessions.workspaceId, personalWorkspaceIds))
    }

    // A room in someone else's workspace can still name this user as its host
    // (host transfer on departure) and as the blocker of a participant. Both
    // foreign keys restrict user deletion, so hand those rooms over first.
    await releaseHostedRoomsInOtherWorkspaces(transaction, userId)
    await transaction
      .delete(timerSessions)
      .where(eq(timerSessions.userId, userId))

    if (personalWorkspaceIds.length > 0) {
      await transaction
        .delete(reminderDeliveries)
        .where(inArray(reminderDeliveries.workspaceId, personalWorkspaceIds))
    }
    // Notifications pin reminders through a restrict-style composite key, so
    // they must be removed first.
    await transaction
      .delete(inAppNotifications)
      .where(eq(inAppNotifications.userId, userId))
    await transaction.delete(reminders).where(eq(reminders.userId, userId))
    await transaction
      .delete(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId))

    const attachmentRows = await transaction
      .delete(attachments)
      .where(
        personalWorkspaceIds.length > 0
          ? or(
              eq(attachments.uploadedByUserId, userId),
              inArray(attachments.workspaceId, personalWorkspaceIds),
            )
          : eq(attachments.uploadedByUserId, userId),
      )
      .returning({
        storageKey: attachments.storageKey,
        uploadExpiresAt: attachments.uploadExpiresAt,
      })
    await queueAttachmentErasures(transaction, attachmentRows)

    // The XP ledger restricts task deletion through its composite quest key,
    // so user-scoped progression records go before workspace content.
    await transaction.delete(xpLedger).where(eq(xpLedger.userId, userId))
    await transaction
      .delete(activityEvents)
      .where(eq(activityEvents.actorUserId, userId))
    await transaction
      .delete(userProgression)
      .where(eq(userProgression.userId, userId))

    if (personalWorkspaceIds.length > 0) {
      await transaction
        .delete(questLabels)
        .where(inArray(questLabels.workspaceId, personalWorkspaceIds))
      await transaction
        .delete(tasks)
        .where(inArray(tasks.workspaceId, personalWorkspaceIds))
      await transaction
        .delete(labels)
        .where(inArray(labels.workspaceId, personalWorkspaceIds))
      await transaction
        .delete(gates)
        .where(inArray(gates.workspaceId, personalWorkspaceIds))
    }

    // Owned workspaces restrict on the owner, so they are removed after all
    // workspace-scoped content; membership and workspace children cascade.
    if (personalWorkspaceIds.length > 0) {
      await transaction
        .delete(workspaces)
        .where(inArray(workspaces.id, personalWorkspaceIds))
    }

    if (userRow) {
      await deleteAccountVerifications(transaction, userId, userRow.email)
    }

    // Sessions, accounts, and user settings cascade from the user row.
    await transaction.delete(users).where(eq(users.id, userId))

    return {
      attachmentKeys: attachmentRows.map((row) => row.storageKey),
      personalWorkspaceIds,
    }
  })
}

type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0]

/**
 * Moves every remaining room hosted by the departing user to another
 * participant so the account row can be deleted. Rooms with nobody else left
 * are removed; their history only ever involved the deleted account. Blocks the
 * user created are re-attributed to the room's current host, so a blocked
 * person is not silently let back in.
 *
 * The user's own participation rows are already deleted by the caller, so any
 * participant found here belongs to someone else.
 */
async function releaseHostedRoomsInOtherWorkspaces(
  transaction: DatabaseTransaction,
  userId: string,
): Promise<void> {
  const hostedRooms = await transaction
    .select({
      id: groupStudySessions.id,
      status: groupStudySessions.status,
    })
    .from(groupStudySessions)
    .where(eq(groupStudySessions.hostUserId, userId))

  for (const room of hostedRooms) {
    // Prefer someone still in the room, then anyone who ever took part.
    const [successor] = await transaction
      .select({
        active: sql<boolean>`${groupStudyParticipants.leftAt} is null`,
        userId: groupStudyParticipants.userId,
      })
      .from(groupStudyParticipants)
      .where(
        and(
          eq(groupStudyParticipants.groupSessionId, room.id),
          ne(groupStudyParticipants.userId, userId),
        ),
      )
      .orderBy(
        sql`(${groupStudyParticipants.leftAt} is null) desc`,
        groupStudyParticipants.joinedAt,
        groupStudyParticipants.id,
      )
      .limit(1)

    if (!successor) {
      await transaction
        .delete(groupStudySessions)
        .where(eq(groupStudySessions.id, room.id))
      continue
    }

    const now = new Date()
    await transaction
      .update(groupStudySessions)
      .set({
        hostUserId: successor.userId,
        updatedAt: now,
        version: sql`${groupStudySessions.version} + 1`,
        // An active room whose remaining people have all left cannot stay open
        // without a live participant to run it.
        ...(room.status === "active" && !successor.active
          ? { endedAt: now, status: "closed" as const }
          : {}),
      })
      .where(eq(groupStudySessions.id, room.id))
  }

  await transaction
    .update(groupStudyBlocks)
    .set({
      blockedByUserId: sql`(
        select ${groupStudySessions.hostUserId}
        from ${groupStudySessions}
        where ${groupStudySessions.id} = ${groupStudyBlocks.groupSessionId}
      )`,
    })
    .where(eq(groupStudyBlocks.blockedByUserId, userId))
}
