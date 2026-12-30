import type { Metadata } from "next"
import { Suspense } from "react"

import { requireWorkspaceAccess } from "@/features/authentication/server/authorization"
import { parseQuestPage } from "@/features/quests/domain/types"
import { TrashLoadingState } from "@/features/quests/components/quest-loading-state"
import { TrashRoute } from "@/features/quests/components/trash-route"

export const metadata: Metadata = { title: "Trash" }

type TrashPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>
}>

export default async function TrashPage({ searchParams }: TrashPageProps) {
  const access = await requireWorkspaceAccess()
  const params = await searchParams

  return (
    <Suspense fallback={<TrashLoadingState />}>
      <TrashRoute access={access} page={parseQuestPage(params.page)} />
    </Suspense>
  )
}
