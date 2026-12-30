import "server-only"

import { and, asc, eq, inArray, lte } from "drizzle-orm"

import type { Database, DatabaseExecutor } from "@/db/client"
import { attachmentErasures } from "@/db/schema"
import type { AttachmentStorage } from "@/features/attachments/storage/attachment-storage"
import { logger } from "@/lib/observability/logger"

const retryDelayMs = 10 * 60_000
const promotionLeaseMs = 5 * 60_000
const batchSize = 16

type RemovedAttachment = Readonly<{
  storageKey: string
  uploadExpiresAt: Date
}>

/** Queue deletion in the same transaction that removes the attachment rows. */
export async function queueAttachmentErasures(
  database: DatabaseExecutor,
  removed: readonly RemovedAttachment[],
  now = new Date(),
) {
  if (removed.length === 0) return

  await database
    .insert(attachmentErasures)
    .values(
      removed.map(({ storageKey, uploadExpiresAt }) => ({
        // Do not clear a staging key while its issued upload URL can recreate it.
        nextAttemptAt:
          storageKey.includes("/staging/") && uploadExpiresAt > now
            ? uploadExpiresAt
            : now,
        storageKey,
      })),
    )
    .onConflictDoNothing()
}

export async function reserveAttachmentPromotionCleanup(
  database: DatabaseExecutor,
  storageKey: string,
) {
  const nextAttemptAt = new Date(Date.now() + promotionLeaseMs)
  await database
    .insert(attachmentErasures)
    .values({ nextAttemptAt, storageKey })
  return nextAttemptAt
}

export async function releaseAttachmentPromotionCleanup(
  database: DatabaseExecutor,
  storageKey: string,
  nextAttemptAt: Date,
) {
  const [released] = await database
    .delete(attachmentErasures)
    .where(
      and(
        eq(attachmentErasures.storageKey, storageKey),
        eq(attachmentErasures.nextAttemptAt, nextAttemptAt),
      ),
    )
    .returning({ storageKey: attachmentErasures.storageKey })
  return Boolean(released)
}

export async function processAttachmentErasures(
  database: Database,
  storage: Pick<AttachmentStorage, "deleteObject">,
  now = new Date(),
  storageKeys?: readonly string[],
) {
  const due = await database.transaction((transaction) => {
    const keys = transaction
      .select({ storageKey: attachmentErasures.storageKey })
      .from(attachmentErasures)
      .where(
        and(
          lte(attachmentErasures.nextAttemptAt, now),
          storageKeys
            ? inArray(attachmentErasures.storageKey, storageKeys)
            : undefined,
        ),
      )
      .orderBy(asc(attachmentErasures.nextAttemptAt))
      .limit(batchSize)
      .for("update", { skipLocked: true })

    return transaction
      .update(attachmentErasures)
      .set({ nextAttemptAt: new Date(now.getTime() + retryDelayMs) })
      .where(inArray(attachmentErasures.storageKey, keys))
      .returning({ storageKey: attachmentErasures.storageKey })
  })

  const deleted = (
    await Promise.all(
      due.map(async ({ storageKey }) => {
        try {
          await storage.deleteObject(storageKey)
          return [storageKey]
        } catch (error) {
          logger.error(
            "Attachment erasure will retry",
            error instanceof Error ? error : undefined,
          )
          return []
        }
      }),
    )
  ).flat()

  if (deleted.length > 0) {
    await database
      .delete(attachmentErasures)
      .where(inArray(attachmentErasures.storageKey, deleted))
  }

  return {
    failed: due.length - deleted.length,
    processed: due.length,
    removed: deleted.length,
  }
}
