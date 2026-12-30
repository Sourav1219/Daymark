import "server-only"
import { createHash } from "node:crypto"
import { cookies } from "next/headers"
import { getCurrentSessionId } from "@/features/authentication/server/authorization"
import {
  cookieConsentName,
  parseCookieConsent,
} from "@/features/privacy/domain/cookie-consent"

// This marker prevents a stale dialog from downloading a different account
// after a session switch. It never authorizes access.
export async function accountExportContext(userId: string) {
  const [currentSessionId, cookieStore] = await Promise.all([
    getCurrentSessionId(),
    cookies(),
  ])
  const cookieConsent = parseCookieConsent(
    cookieStore.get(cookieConsentName)?.value,
  )

  return {
    scope: createHash("sha256")
      .update(JSON.stringify([userId, currentSessionId]))
      .digest("hex"),
    options: {
      browserPreferenceConsent:
        cookieConsent === null
          ? null
          : {
              personalization: cookieConsent === "preferences",
              preferences: cookieConsent === "preferences",
            },
      currentSessionId,
    },
  }
}
