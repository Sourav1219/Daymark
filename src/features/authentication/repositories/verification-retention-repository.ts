import "server-only"

import { and, eq, inArray, lt, or, sql } from "drizzle-orm"

import type { DatabaseExecutor } from "@/db/client"
import { verifications } from "@/db/schema"
import {
  hashedPasswordResetIdentifierPrefix,
  passwordResetIdentifierPrefix,
} from "@/features/authentication/server/password-reset-identifier"

/**
 * Deletes all verification rows (OTP / email-verification tokens) whose
 * `expires_at` is strictly before `cutoff`.
 *
 * These rows are created during email-verification and password-reset flows.
 * When a registration is abandoned the token expires but no later step
 * removes the row, leaving PII (the email address stored in `identifier`)
 * in the table indefinitely.  This function is called by the retention cron
 * to reclaim those orphaned rows.
 */
export async function deleteExpiredVerificationsBefore(
  database: DatabaseExecutor,
  cutoff: Date,
): Promise<number> {
  const deleted = await database
    .delete(verifications)
    .where(lt(verifications.expiresAt, cutoff))
    .returning({ id: verifications.id })

  return deleted.length
}

/**
 * Remove email OTPs and password reset credentials as part of account erasure.
 */
export async function deleteAccountVerifications(
  database: DatabaseExecutor,
  userId: string,
  accountEmail: string,
): Promise<number> {
  const email = accountEmail.toLowerCase()
  const otpIdentifiers = [
    "email-verification",
    "sign-in",
    "forget-password",
    "change-email",
  ].map((kind) => `${kind}-otp-${email}`)
  const deleted = await database
    .delete(verifications)
    .where(
      or(
        inArray(verifications.identifier, [
          accountEmail,
          email,
          ...otpIdentifiers,
        ]),
        sql`starts_with(${verifications.identifier}, ${`change-email-otp-${email}-`})`,
        and(
          eq(verifications.value, userId),
          or(
            sql`starts_with(${verifications.identifier}, ${passwordResetIdentifierPrefix})`,
            sql`starts_with(${verifications.identifier}, ${hashedPasswordResetIdentifierPrefix})`,
          ),
        ),
      ),
    )
    .returning({ id: verifications.id })

  return deleted.length
}
