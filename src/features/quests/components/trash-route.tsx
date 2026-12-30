import Link from "next/link"
import { ChevronLeft } from "lucide-react"

import "@/app/styles/quest-studio.css"

import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { DeleteAllTasks } from "./permanent-delete-sheet"
import { QuestList } from "@/features/quests/components/quest-list"
import { QuestPagination } from "@/features/quests/components/quest-pagination"
import { questPageSize } from "@/features/quests/domain/types"
import {
  getTrashSnapshot,
  getQuestList,
} from "@/features/quests/queries/quest-query-service"
import { getUserSettings } from "@/features/reminders/queries/user-settings-query-service"

/**
 * Trash on its own page: only deleted tasks, grouped into what can still be
 * restored today and what can only be removed. Home's "Deleted today" row
 * opens it, and back returns there.
 */
export async function TrashRoute({
  access,
  page = 1,
}: Readonly<{ access: AccessContext; page?: number }>) {
  const now = new Date()
  const [deleted, settings, snapshot] = await Promise.all([
    getQuestList(access, "deleted", {
      includeLabelBadges: false,
      limit: questPageSize + 1,
      now,
      offset: (page - 1) * questPageSize,
    }),
    getUserSettings(access),
    getTrashSnapshot(access, now),
  ])
  const quests = deleted.slice(0, questPageSize)
  const hasNextPage = deleted.length > questPageSize
  const { count } = snapshot

  return (
    <div className="quest-studio-page">
      <div className="quest-studio trash-page">
        <header className="quest-overview" data-view="trash">
          <Link
            aria-label="Back to Home"
            className="quest-overview__back"
            href="/today"
          >
            <ChevronLeft aria-hidden="true" />
          </Link>
          <div className="quest-overview__copy">
            <h1>Trash</h1>
            <p className="quest-overview__sub">
              {count === 0
                ? "Nothing here"
                : `${count} ${count === 1 ? "task" : "tasks"}`}
            </p>
          </div>
          {count > 0 && <DeleteAllTasks snapshot={snapshot} />}
        </header>

        <section aria-label="Deleted tasks" className="quest-studio__panel">
          <QuestList
            emptyDescription="Tasks you delete show here. You can restore them until midnight on the day you delete them."
            emptyTitle="Trash is empty"
            mode="deleted"
            quests={quests}
            referenceNow={now.toISOString()}
            timezone={settings.timezone}
          />
          <QuestPagination
            hasNextPage={hasNextPage}
            page={count ? page : 1}
            paramName="page"
          />
        </section>
      </div>
    </div>
  )
}
