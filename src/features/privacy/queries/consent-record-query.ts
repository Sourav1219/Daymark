import "server-only"

import { eq } from "drizzle-orm"

import { getDatabase } from "@/db/client"
import { users } from "@/db/schema"
import type { ConsentRecordView } from "@/features/privacy/ui/privacy-experience"

/** Absolute, timezone-explicit text so server and client render identically. */
function formatAcceptedAt(value: Date): string {
  return `${new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  }).format(value)} UTC`
}

function consentRecord(
  id: string,
  item: string,
  acceptedAt: Date | null,
  version: string | null,
): ConsentRecordView | null {
  return acceptedAt && version
    ? { givenAt: formatAcceptedAt(acceptedAt), id, item, version }
    : null
}

/**
 * The agreements this account actually accepted at sign-up, read from the
 * user row. Nothing is invented: an account without a stored acceptance
 * (for example one created before acceptance was recorded) returns nothing.
 */
export async function getConsentRecords(
  userId: string,
): Promise<readonly ConsentRecordView[]> {
  const [acceptance] = await getDatabase()
    .select({
      ageConfirmedAt: users.ageConfirmedAt,
      ageRequirementVersion: users.ageRequirementVersion,
      privacyNoticeAcknowledgedAt: users.privacyNoticeAcknowledgedAt,
      privacyNoticeVersion: users.privacyNoticeVersion,
      termsAcceptedAt: users.termsAcceptedAt,
      termsVersion: users.termsVersion,
    })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1)

  if (!acceptance) return []

  return [
    consentRecord(
      "terms",
      "Terms of Service",
      acceptance.termsAcceptedAt,
      acceptance.termsVersion,
    ),
    consentRecord(
      "privacy-notice",
      "Privacy Notice acknowledged",
      acceptance.privacyNoticeAcknowledgedAt,
      acceptance.privacyNoticeVersion,
    ),
    consentRecord(
      "age",
      "Confirmed 18 years or older",
      acceptance.ageConfirmedAt,
      acceptance.ageRequirementVersion,
    ),
  ].filter((record): record is ConsentRecordView => record !== null)
}
