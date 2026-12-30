import "server-only"

import { getDatabase, type Database } from "@/db/client"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import {
  listDueSoonQuestViews,
  listNotificationViews,
  listReminderViews,
} from "@/features/reminders/repositories/reminder-repository"

export function getReminderList(
  access: AccessContext,
  database: Database = getDatabase(),
  page?: number,
) {
  return page
    ? listReminderViews(database, access, 101, (page - 1) * 100)
    : listReminderViews(database, access)
}

export function getNotificationList(
  access: AccessContext,
  database: Database = getDatabase(),
) {
  return listNotificationViews(database, access)
}

const automaticDeadlineWindowMs = 30 * 60_000

export async function getReminderInbox(
  access: AccessContext,
  options: Readonly<{ database?: Database; now?: Date }> = {},
) {
  const database = options.database ?? getDatabase()
  const now = options.now ?? new Date()

  const [upcoming, notifications] = await Promise.all([
    listDueSoonQuestViews(database, access, { now, limit: 21 }),
    getNotificationList(access, database),
  ])
  const until = now.getTime() + automaticDeadlineWindowMs
  const dueSoonQuests = upcoming
    .filter((task) => Date.parse(task.dueAt) < until)
    .slice(0, 20)
  const next = upcoming[dueSoonQuests.length]
  const refreshAt = next
    ? Math.max(
        Date.parse(next.dueAt) - automaticDeadlineWindowMs + 1,
        dueSoonQuests.length === 20 ? Date.parse(dueSoonQuests[0]!.dueAt) : 0,
      )
    : undefined
  return {
    dueSoonQuests,
    ...(notifications.length ? { notifications } : {}),
    ...(refreshAt ? { refreshAt } : {}),
  }
}
