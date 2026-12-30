import "server-only"

import { and, gt, inArray } from "drizzle-orm"

import { getDatabase } from "@/db/client"
import { verifications } from "@/db/schema"
import { passwordResetTokenSchema } from "@/features/authentication/application/validation"
import {
  hashPasswordResetIdentifier,
  passwordResetIdentifierPrefix,
} from "@/features/authentication/server/password-reset-identifier"

export async function isPasswordResetTokenActive(
  untrustedToken: string,
): Promise<boolean> {
  const parsed = passwordResetTokenSchema.safeParse(untrustedToken)
  if (!parsed.success) return false
  const identifier = `${passwordResetIdentifierPrefix}${parsed.data}`

  const [verification] = await getDatabase()
    .select({ id: verifications.id })
    .from(verifications)
    .where(
      and(
        inArray(verifications.identifier, [
          hashPasswordResetIdentifier(identifier),
          identifier,
        ]),
        gt(verifications.expiresAt, new Date()),
      ),
    )
    .limit(1)

  return Boolean(verification)
}
