import type { Metadata } from "next"
import { Suspense } from "react"
import { redirect } from "next/navigation"

import { requireWorkspaceAccess } from "@/features/authentication/server/authorization"
import { QuestRoute } from "@/features/quests/components/quest-route"
import { parseQuestFilters } from "@/features/quests/validation/quest-validation"
import { parseQuestPage } from "@/features/quests/domain/types"
import { QuestLoadingState } from "@/features/quests/components/quest-loading-state"

export const metadata: Metadata = { title: "Tasks" }

type QuestsPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>
}>

export default async function QuestsPage({ searchParams }: QuestsPageProps) {
  const access = await requireWorkspaceAccess()
  const params = await searchParams
  // Trash has its own page now; old links to the Tasks page's Trash land there.
  if (params.view === "trash") redirect("/trash")
  const filters = parseQuestFilters(params)

  return (
    <Suspense fallback={<QuestLoadingState />}>
      <QuestRoute
        access={access}
        browse={params.view === "all"}
        arrange={params.arrange === "1"}
        filters={filters}
        kind="quests"
        page={parseQuestPage(params.page)}
        trashPage={parseQuestPage(params.trashPage)}
      />
    </Suspense>
  )
}
