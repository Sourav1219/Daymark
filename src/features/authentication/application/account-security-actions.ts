"use server"

import { revalidatePath } from "next/cache"
import { cookies, headers } from "next/headers"

import { getDatabase } from "@/db/client"
import { processAttachmentErasures } from "@/features/attachments/mutations/attachment-erasure-service"
import { createR2AttachmentStorage } from "@/features/attachments/storage/r2-attachment-storage"
import {
  requireUser,
  requireWorkspaceAccess,
} from "@/features/authentication/server/authorization"
import { deleteUserAndOwnedData } from "@/features/authentication/mutations/account-deletion-service"
import { resetUserContentData } from "@/features/authentication/mutations/account-data-reset-service"
import { accountExportContext } from "@/features/authentication/export/account-export-context"
import {
  accountExportSummary,
  buildAccountExport,
} from "@/features/authentication/export/account-export-service"
import { buildAccountExportPdf } from "@/features/authentication/export/account-export-pdf"
import {
  listActiveSessionRecords,
  revokeAllSessionRecords,
  revokeSessionRecord,
} from "@/features/authentication/repositories/session-management-repository"
import { getAuth } from "@/features/authentication/server/auth"
import type { ActionResult } from "@/lib/actions/action-result"
import { validationFailure } from "@/lib/actions/action-helpers"
import { r2EnvFromServerEnv } from "@/lib/env/schema"
import { readServerEnv } from "@/lib/env/server"
import { accountRateLimitFailure } from "@/features/authentication/server/account-rate-limit"
import { and, eq, isNotNull } from "drizzle-orm"
import { accounts } from "@/db/schema"
import { logger, logSecurityEvent } from "@/lib/observability/logger"
import { z } from "zod"
import {
  publishRealtimeEvent,
  roomRealtimeChannel,
  userSessionRealtimeChannel,
} from "@/lib/realtime/realtime-events"
export type SessionView = Readonly<{
  createdAt: string
  expiresAt: string
  id: string
  ipAddress: string | null
  userAgent: string | null
}>

export type ExportDataState = ActionResult<{
  json: {
    scope: string
    filename: string
    mimeType: "application/json"
  }
  pdf: {
    base64: string
    filename: string
    mimeType: "application/pdf"
  } | null
  summary: {
    partial: boolean
    consentRecords: number
    sessions: number
    sharedGroups: number
    tasks: number
    workspaces: number
  }
}> | null
export type DeleteAccountState = ActionResult<{ deleted: true }> | null
export type ResetAccountDataState = ActionResult<{ reset: true }> | null

const revokeSessionSchema = z.object({ sessionId: z.uuid() })
const deleteAccountPasswordSchema = z.object({
  password: z.string().min(1).max(128),
})
const deleteAccountConfirmationSchema = z.object({
  confirmation: z
    .string()
    .trim()
    .refine((val) => val.toUpperCase() === "DELETE", {
      message: 'Type "DELETE" to confirm account deletion.',
    }),
})
const resetAccountDataConfirmationSchema = z.object({
  confirmation: z
    .string()
    .trim()
    .refine((val) => val.toUpperCase() === "RESET", {
      message: 'Type "RESET" to confirm the fresh start.',
    }),
})
const exportAccountDataSchema = z.object({
  includePdf: z.boolean(),
})

export async function listActiveSessionsAction(): Promise<
  ActionResult<readonly SessionView[]>
> {
  const user = await requireUser()
  const limited = await accountRateLimitFailure(user.id)
  if (limited) return limited

  const records = await listActiveSessionRecords(
    getDatabase(),
    user.id,
    new Date(),
  )

  return {
    data: records.map((record) => ({
      createdAt: record.createdAt.toISOString(),
      expiresAt: record.expiresAt.toISOString(),
      id: record.id,
      ipAddress: record.ipAddress,
      userAgent: record.userAgent,
    })),
    ok: true,
  }
}

export async function revokeSessionAction(input: {
  sessionId: string
}): Promise<ActionResult<{ revoked: boolean }>> {
  const user = await requireUser()
  const limited = await accountRateLimitFailure(user.id)
  if (limited) return limited

  const parsed = revokeSessionSchema.safeParse(input)
  if (!parsed.success) {
    return validationFailure("That session could not be identified.", {})
  }

  const revoked = await revokeSessionRecord(getDatabase(), {
    sessionId: parsed.data.sessionId,
    userId: user.id,
  })
  if (revoked) {
    logSecurityEvent("session.revoked", {
      sessionId: parsed.data.sessionId,
      userId: user.id,
    })
    await publishRealtimeEvent(userSessionRealtimeChannel(user.id), {
      kind: "revoked",
      sessionId: parsed.data.sessionId,
    })
  }
  revalidatePath("/profile")

  return { data: { revoked }, ok: true }
}

/**
 * Revokes every session across all devices. The current cookie is cleared by
 * the Better Auth sign-out call afterwards.
 */
export async function signOutEverywhereAction(): Promise<
  ActionResult<{ signedOut: true }>
> {
  const user = await requireUser()
  const limited = await accountRateLimitFailure(user.id)
  if (limited) return limited

  await revokeAllSessionRecords(getDatabase(), user.id)
  logSecurityEvent("session.revoked_all", { userId: user.id })
  await getAuth().api.signOut({ headers: await headers() })
  await publishRealtimeEvent(userSessionRealtimeChannel(user.id), {
    kind: "revoked-all",
  })

  return { data: { signedOut: true }, ok: true }
}

export async function exportAccountDataAction(input: {
  includePdf: boolean
}): Promise<ExportDataState> {
  const access = await requireWorkspaceAccess()
  const user = await requireUser()
  const limited = await accountRateLimitFailure(user.id)
  if (limited) return limited

  const parsed = exportAccountDataSchema.safeParse(input)
  if (!parsed.success) {
    return validationFailure("Choose a valid export format and try again.", {})
  }

  const { scope, options } = await accountExportContext(access.userId)
  const database = getDatabase()
  const summary = await accountExportSummary(database, access, options)
  const payload = parsed.data.includePdf
    ? await buildAccountExport(database, access, options)
    : null
  const pdf = payload ? await buildAccountExportPdf(payload) : null
  const date = new Date().toISOString().slice(0, 10)
  return {
    data: {
      json: {
        scope,
        filename: `traketo-export-${date}.json`,
        mimeType: "application/json",
      },
      pdf: pdf
        ? {
            base64: Buffer.from(pdf).toString("base64"),
            filename: `traketo-export-${date}.pdf`,
            mimeType: "application/pdf",
          }
        : null,
      summary: {
        partial: Boolean(payload?.exportMetadata.partialSections.length),
        ...summary,
      },
    },
    ok: true,
  }
}

export async function resetAccountDataAction(
  _previousState: ResetAccountDataState,
  formData: FormData,
): Promise<ResetAccountDataState> {
  const access = await requireWorkspaceAccess()
  const limited = await accountRateLimitFailure(access.userId)
  if (limited) return limited

  const parsed = resetAccountDataConfirmationSchema.safeParse({
    confirmation: formData.get("confirmation"),
  })
  if (!parsed.success) {
    return validationFailure('Type "RESET" to confirm the fresh start.', {
      confirmation: ['Type "RESET" exactly to confirm.'],
    })
  }

  const summary = await resetUserContentData(getDatabase(), access)
  logSecurityEvent("account.data_reset", {
    userId: access.userId,
    workspaceId: access.workspaceId,
  })

  await Promise.all(
    summary.changedGroupRoomIds.map((id) =>
      publishRealtimeEvent(roomRealtimeChannel(id), { changedAt: Date.now() }),
    ),
  )

  if (summary.attachmentKeys.length > 0) {
    await removeAttachmentObjects(summary.attachmentKeys)
  }

  revalidatePath("/", "layout")
  return { data: { reset: true }, ok: true }
}

export async function deleteAccountAction(
  _previousState: DeleteAccountState,
  formData: FormData,
): Promise<DeleteAccountState> {
  const user = await requireUser()
  const limited = await accountRateLimitFailure(user.id)
  if (limited) return limited

  const database = getDatabase()
  const [credentialAccount] = await database
    .select({ id: accounts.id })
    .from(accounts)
    .where(and(eq(accounts.userId, user.id), isNotNull(accounts.password)))
    .limit(1)

  const hasPassword = Boolean(credentialAccount)

  if (hasPassword) {
    const parsed = deleteAccountPasswordSchema.safeParse({
      password: formData.get("password"),
    })
    if (!parsed.success) {
      return validationFailure(
        "Enter your password to confirm account deletion.",
        { password: ["Your password is required."] },
      )
    }

    // The password check runs against the live auth provider before any purge;
    // a failed verification leaves every record untouched.
    const verification = await getAuth()
      .api.verifyPassword({
        body: { password: parsed.data.password },
        headers: await headers(),
      })
      .catch(() => null)

    if (!verification?.status) {
      return {
        error: {
          code: "VALIDATION_ERROR",
          fieldErrors: { password: ["That password is not correct."] },
          message: "Review the deletion confirmation and try again.",
        },
        ok: false,
      }
    }
  } else {
    const parsed = deleteAccountConfirmationSchema.safeParse({
      confirmation: formData.get("confirmation"),
    })
    if (!parsed.success) {
      return validationFailure('Type "DELETE" to confirm account deletion.', {
        confirmation: ['Type "DELETE" exactly to confirm.'],
      })
    }
  }

  const summary = await deleteUserAndOwnedData(database, user.id)
  logSecurityEvent("account.deleted", { userId: user.id })

  if (summary.attachmentKeys.length > 0) {
    await removeAttachmentObjects(summary.attachmentKeys)
  }

  await getAuth().api.signOut({ headers: await headers() })
  const cookieStore = await cookies()
  cookieStore.delete("questly.session_token")
  cookieStore.delete("questly.session_data")

  return { ok: true, data: { deleted: true } }
}

/**
 * Attempt immediate deletion. The erasure queue was committed with the account
 * mutation, so the scheduled worker can retry failures or resume unprocessed batches.
 */
async function removeAttachmentObjects(storageKeys: readonly string[]) {
  const env = readServerEnv()
  const r2 = r2EnvFromServerEnv(env)
  if (!r2) return

  try {
    await processAttachmentErasures(
      getDatabase(),
      createR2AttachmentStorage(r2),
      new Date(),
      storageKeys,
    )
  } catch (error) {
    logger.error(
      "Immediate attachment erasure could not run",
      error instanceof Error ? error : undefined,
    )
  }
}
