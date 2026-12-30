import type { Metadata } from "next"

import { getDatabase } from "@/db/client"
import {
  getCurrentSessionId,
  requireUser,
  requireWorkspaceAccess,
} from "@/features/authentication/server/authorization"
import { ProfileExperience } from "@/features/authentication/ui/profile-experience"
import type { SessionView } from "@/features/authentication/application/account-security-actions"
import { hasAccountPassword } from "@/features/authentication/repositories/account-repository"
import { listActiveSessionRecords } from "@/features/authentication/repositories/session-management-repository"
import {
  findProfilePhotoRecord,
  profilePhotoUrl,
} from "@/features/authentication/repositories/profile-photo-repository"
import { getUserSettings } from "@/features/reminders/queries/user-settings-query-service"
import { getAuthorizedWorkspaceSummary } from "@/features/workspaces/application/get-workspace-summary"
import { readServerEnv } from "@/lib/env/server"

export const metadata: Metadata = { title: "Profile" }

export default async function ProfilePage() {
  const env = readServerEnv()
  const [user, access, currentSessionId] = await Promise.all([
    requireUser(),
    requireWorkspaceAccess(),
    getCurrentSessionId(),
  ])
  const database = getDatabase()
  const [workspace, sessionRecords, hasPassword, profilePhoto, settings] =
    await Promise.all([
      getAuthorizedWorkspaceSummary(access),
      listActiveSessionRecords(database, user.id, new Date()),
      hasAccountPassword(database, user.id),
      findProfilePhotoRecord(database, user.id),
      getUserSettings(access),
    ])
  const sessions: readonly SessionView[] = sessionRecords.map((record) => ({
    createdAt: record.createdAt.toISOString(),
    expiresAt: record.expiresAt.toISOString(),
    id: record.id,
    ipAddress: record.ipAddress,
    userAgent: record.userAgent,
  }))
  const joined = new Intl.DateTimeFormat("en", {
    month: "short",
    timeZone: settings.timezone,
    year: "numeric",
  }).format(user.createdAt)

  return (
    <ProfileExperience
      currentSessionId={currentSessionId}
      email={user.email}
      emailReminderConsent={{
        changedAt:
          settings.emailRemindersConsentChangedAt?.toISOString() ?? null,
        enabled: settings.emailRemindersEnabled,
        version: settings.version,
      }}
      hasPassword={hasPassword}
      initialSessions={sessions}
      joined={joined}
      name={user.name}
      photoUrl={profilePhoto ? profilePhotoUrl(profilePhoto.version) : null}
      pushPublicKey={env.VAPID_PUBLIC_KEY ?? null}
      role={access.role}
      timezone={settings.timezone}
      timezoneManual={Boolean(settings.timezoneSetManuallyAt)}
      settingsVersion={settings.version}
      workspaceName={workspace?.name ?? "Personal workspace"}
    />
  )
}
