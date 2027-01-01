import { forbidden, redirect } from "next/navigation"

import { requireWorkspaceAccess } from "@/features/authentication/server/authorization"
import { getAuthorizedWorkspaceSummary } from "@/features/workspaces/application/get-workspace-summary"

type WorkspacePageProps = Readonly<{
  params: Promise<{ workspaceId: string }>
}>

export default async function WorkspacePage({ params }: WorkspacePageProps) {
  const { workspaceId } = await params
  const access = await requireWorkspaceAccess(workspaceId)
  const workspace = await getAuthorizedWorkspaceSummary(access)

  if (!workspace) {
    forbidden()
  }

  redirect("/today")
}
