import "server-only"

import { createHash } from "node:crypto"

export const passwordResetIdentifierPrefix = "reset-password:"
export const hashedPasswordResetIdentifierPrefix = "reset-password-sha256:"

export function hashPasswordResetIdentifier(identifier: string) {
  const hash = createHash("sha256").update(identifier).digest("base64url")
  return `${hashedPasswordResetIdentifierPrefix}${hash}`
}
