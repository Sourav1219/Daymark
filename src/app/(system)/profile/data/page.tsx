import type { Metadata } from "next"

import { getDatabase } from "@/db/client"
import { hasAccountPassword } from "@/features/authentication/repositories/account-repository"
import {
  requireUser,
  requireWorkspaceAccess,
} from "@/features/authentication/server/authorization"
import { ProfileDataExperience } from "@/features/authentication/ui/profile-data-experience"
import { getUserSettings } from "@/features/reminders/queries/user-settings-query-service"

export const metadata: Metadata = { title: "Data & consent" }

export default async function ProfileDataPage() {
  const [user, access] = await Promise.all([
    requireUser(),
    requireWorkspaceAccess(),
  ])
  const [settings, hasPassword] = await Promise.all([
    getUserSettings(access),
    hasAccountPassword(getDatabase(), user.id),
  ])

  return (
    <ProfileDataExperience
      emailReminderConsent={{
        changedAt:
          settings.emailRemindersConsentChangedAt?.toISOString() ?? null,
        enabled: settings.emailRemindersEnabled,
        version: settings.version,
      }}
      hasPassword={hasPassword}
    />
  )
}
