import "server-only"

import {
  and,
  eq,
  inArray,
  isNotNull,
  isNull,
  lte,
  notExists,
  sql,
} from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import type { DatabaseExecutor } from "@/db/client"
import {
  activityEvents,
  attachments,
  questLabels,
  inAppNotifications,
  reminders,
  tasks,
  xpLedger,
} from "@/db/schema"

import { queueAttachmentErasures } from "@/features/attachments/mutations/attachment-erasure-service"

const childTasks = alias(tasks, "child_tasks")

// Keep ledger identities and recurrence links, never the deleted content.
export async function erasePurgedQuestContent(
  tx: DatabaseExecutor,
  ids: readonly string[],
  now: Date,
) {
  for (let offset = 0; offset < ids.length; offset += 500) {
    const batch = ids.slice(offset, offset + 500)
    await tx
      .update(tasks)
      .set({
        title: "Deleted task",
        pendingSchedule: null,
        description: "",
        customType: null,
        projectId: null,
      })
      .where(and(inArray(tasks.id, batch), isNotNull(tasks.purgedAt)))
    await tx
      .update(activityEvents)
      .set({
        payload: sql`jsonb_set(${activityEvents.payload}, '{questTitle}', to_jsonb('Deleted task'::text))`,
      })
      .where(
        and(
          eq(activityEvents.subjectType, "quest"),
          inArray(activityEvents.subjectId, batch),
        ),
      )
    await tx.delete(questLabels).where(inArray(questLabels.questId, batch))
    const removed = await tx
      .delete(attachments)
      .where(inArray(attachments.questId, batch))
      .returning({
        storageKey: attachments.storageKey,
        uploadExpiresAt: attachments.uploadExpiresAt,
      })
    await queueAttachmentErasures(tx, removed, now)
  }
}

export function purgeStaleDeletedTasks(
  database: DatabaseExecutor,
  cutoff: Date,
  purgedAt: Date,
): Promise<number> {
  return database.transaction(async (tx) => {
    const rows = await tx
      .update(tasks)
      .set({ purgedAt })
      .where(
        and(
          isNotNull(tasks.deletedAt),
          isNull(tasks.purgedAt),
          lte(tasks.deletedAt, cutoff),
        ),
      )
      .returning({ id: tasks.id })
    await erasePurgedQuestContent(
      tx,
      rows.map((row) => row.id),
      purgedAt,
    )
    return rows.length
  })
}

/**
 * Hard deletes long-expired tombstones. Every restrict foreign key pointing
 * at tasks must be empty for a row to go; referenced rows are left for a
 * later sweep once their dependents are gone.
 */
export async function deletePurgedTaskTombstones(
  database: DatabaseExecutor,
  cutoff: Date,
): Promise<number> {
  const deleted = await database
    .delete(tasks)
    .where(
      and(
        isNotNull(tasks.purgedAt),
        lte(tasks.purgedAt, cutoff),
        notExists(
          database
            .select({ one: sql`1` })
            .from(reminders)
            .where(
              and(
                eq(reminders.questId, tasks.id),
                eq(reminders.workspaceId, tasks.workspaceId),
              ),
            ),
        ),
        notExists(
          database
            .select({ one: sql`1` })
            .from(inAppNotifications)
            .where(
              and(
                eq(inAppNotifications.questId, tasks.id),
                eq(inAppNotifications.workspaceId, tasks.workspaceId),
              ),
            ),
        ),
        notExists(
          database
            .select({ one: sql`1` })
            .from(xpLedger)
            .where(
              and(
                eq(xpLedger.questId, tasks.id),
                eq(xpLedger.workspaceId, tasks.workspaceId),
              ),
            ),
        ),
        notExists(
          database
            .select({ one: sql`1` })
            .from(attachments)
            .where(
              and(
                eq(attachments.questId, tasks.id),
                eq(attachments.workspaceId, tasks.workspaceId),
              ),
            ),
        ),
        notExists(
          database
            .select({ one: sql`1` })
            .from(childTasks)
            .where(
              and(
                eq(childTasks.parentTaskId, tasks.id),
                eq(childTasks.workspaceId, tasks.workspaceId),
              ),
            ),
        ),
      ),
    )
    .returning({ id: tasks.id })

  return deleted.length
}
