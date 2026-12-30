import "server-only"

import { and, eq, isNull } from "drizzle-orm"

import { getDatabase } from "@/db/client"
import { userSettings, workspaces } from "@/db/schema"
import { defaultTimezone } from "@/features/reminders/domain/timezone"
import type { PrivacyCentreUser } from "@/features/privacy/ui/privacy-experience"

type SessionUser = Readonly<{
  createdAt: Date
  email: string
  emailVerified: boolean
  id: string
  name: string
}>

/**
 * The signed-in account as the Privacy Centre describes it, with the timezone
 * and personal workspace actually stored for it rather than placeholders.
 */
export async function getPrivacyCentreUser(
  user: SessionUser,
): Promise<PrivacyCentreUser> {
  const database = getDatabase()
  const [[settings], [workspace]] = await Promise.all([
    database
      .select({ timezone: userSettings.timezone })
      .from(userSettings)
      .where(eq(userSettings.userId, user.id))
      .limit(1),
    database
      .select({ name: workspaces.name })
      .from(workspaces)
      .where(
        and(
          eq(workspaces.ownerUserId, user.id),
          eq(workspaces.kind, "personal"),
          isNull(workspaces.deletedAt),
        ),
      )
      .limit(1),
  ])

  return {
    createdAt: user.createdAt.toISOString(),
    email: user.email,
    emailVerified: user.emailVerified,
    id: user.id,
    name: user.name,
    timezone: settings?.timezone ?? defaultTimezone,
    workspaceName: workspace?.name,
  }
}
