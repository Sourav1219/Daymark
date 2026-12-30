import "server-only"

import { getDatabase } from "@/db/client"
import { getCurrentUser } from "@/features/authentication/server/authorization"
import type { PrivacyRequestType } from "@/features/privacy/domain/privacy-request"
import { getConsentRecords } from "@/features/privacy/queries/consent-record-query"
import { getGuestPrivacyRequests } from "@/features/privacy/queries/guest-privacy-receipt"
import { getPrivacyCentreUser } from "@/features/privacy/queries/privacy-centre-user"
import { listPrivacyRequestsForUser } from "@/features/privacy/repositories/privacy-request-repository"
import {
  PrivacyExperience,
  type CentreTab,
} from "@/features/privacy/ui/privacy-experience"

export const validTabs: readonly CentreTab[] = [
  "policy",
  "inventory",
  "consent",
  "rights",
]

export function isPrivacyTab(value: unknown): value is CentreTab {
  return validTabs.some((tab) => tab === value)
}

async function getPrivacyData(tab: CentreTab) {
  const currentUser = await getCurrentUser()
  if (!currentUser) {
    return {
      user: null,
      initialRequests: tab === "rights" ? await getGuestPrivacyRequests() : [],
      consentRecords: [],
    }
  }
  const [user, initialRequests, consentRecords] = await Promise.all([
    getPrivacyCentreUser(currentUser),
    listPrivacyRequestsForUser(getDatabase(), currentUser.id),
    getConsentRecords(currentUser.id),
  ])
  return { user, initialRequests, consentRecords }
}

export async function PrivacyPageContent(props: {
  initialTab: CentreTab
  initialRequestType?: PrivacyRequestType
  isSubpage?: boolean
}) {
  const data = await getPrivacyData(props.initialTab)
  return <PrivacyExperience {...props} {...data} />
}
