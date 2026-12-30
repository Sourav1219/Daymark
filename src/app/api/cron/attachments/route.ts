import { authorizeCronRequest } from "@/app/api/cron/cron-auth"
import { getDatabase } from "@/db/client"
import { processAttachmentErasures } from "@/features/attachments/mutations/attachment-erasure-service"
import { cleanupAbandonedAttachments } from "@/features/attachments/mutations/attachment-mutation-service"
import { sumRetainedAttachmentBytes } from "@/features/attachments/repositories/attachment-repository"
import { createR2AttachmentStorage } from "@/features/attachments/storage/r2-attachment-storage"
import { r2EnvFromServerEnv } from "@/lib/env/schema"
import { readServerEnv } from "@/lib/env/server"
import { logger } from "@/lib/observability/logger"
import {
  observeCronOutcome,
  observeStorageUsage,
} from "@/lib/observability/metrics"

export const dynamic = "force-dynamic"
export const maxDuration = 60

/** Retained attachment bytes at which the cron run logs a warning. */
const storageAlertThresholdBytes = 5 * 1024 * 1024 * 1024
const noStore = { "Cache-Control": "no-store" } as const

async function handleAttachmentCleanup(request: Request) {
  const env = readServerEnv()
  if (!authorizeCronRequest(request, "attachments")) {
    observeCronOutcome("attachments", "denied")
    return Response.json(
      { error: "Unauthorized." },
      { headers: noStore, status: 401 },
    )
  }
  const r2 = r2EnvFromServerEnv(env)
  if (!r2) {
    return Response.json(
      { error: "Attachment cleanup unavailable." },
      { headers: noStore, status: 503 },
    )
  }

  try {
    const database = getDatabase()
    const storage = createR2AttachmentStorage(r2)
    // Leave time for abandoned uploads and usage monitoring.
    const deadline = Date.now() + 20_000
    const erasure = { failed: 0, processed: 0, removed: 0 }
    for (let batch = 0; batch < 64 && Date.now() < deadline; batch++) {
      const result = await processAttachmentErasures(database, storage)
      erasure.failed += result.failed
      erasure.processed += result.processed
      erasure.removed += result.removed
      if (result.processed < 16) break
    }
    const abandoned = await cleanupAbandonedAttachments(database, storage)
    const summary = {
      failed: erasure.failed + abandoned.failed,
      processed: erasure.processed + abandoned.processed,
      removed: erasure.removed + abandoned.removed,
    }
    observeCronOutcome("attachments", summary.failed ? "partial" : "success")

    try {
      const totalBytes = await sumRetainedAttachmentBytes(database)
      observeStorageUsage(totalBytes, storageAlertThresholdBytes)
    } catch (usageError) {
      logger.warn("Attachment storage usage observation failed", {
        error:
          usageError instanceof Error ? usageError.name : typeof usageError,
      })
    }

    return Response.json(summary, { headers: noStore })
  } catch (error) {
    logger.error(
      "Attachment cleanup incident",
      error instanceof Error ? error : undefined,
      {
        code:
          error instanceof Error && "code" in error
            ? String(error.code)
            : "cleanup_failure",
      },
    )
    observeCronOutcome("attachments", "partial")
    return Response.json(
      { error: "Attachment cleanup failed." },
      { headers: noStore, status: 500 },
    )
  }
}

export const GET = handleAttachmentCleanup
export const POST = handleAttachmentCleanup
