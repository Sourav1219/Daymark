import type { ReactNode } from "react"
import type { Route } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, CheckCheck } from "lucide-react"

import "@/app/styles/quest-studio.css"

import { PageHeading } from "@/components/system/page-heading"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  attachmentStorageAvailable,
  getAttachmentsByQuest,
} from "@/features/attachments/queries/attachment-query-service"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { getGateList } from "@/features/gates/queries/gate-query-service"
import { getLabelList } from "@/features/labels/queries/label-query-service"
import { QuestActiveBoard } from "@/features/quests/components/quest-active-board"
import { QuestFilterBar } from "@/features/quests/components/quest-filter-bar"
import { QuestList } from "@/features/quests/components/quest-list"
import {
  defaultQuestFilters,
  isQuestFiltered,
  questManualOrderLimit,
  questPageSize,
  type QuestListFilters,
} from "@/features/quests/domain/types"
import {
  getQuestList,
  getQuestParentOptions,
  getTasksAddedToday,
} from "@/features/quests/queries/quest-query-service"
import { getUserSettings } from "@/features/reminders/queries/user-settings-query-service"
import { QuestPagination } from "@/features/quests/components/quest-pagination"
import { getHomeFacets } from "@/features/today/queries/home-query"

type QuestRouteKind = "cleared" | "quests" | "today"

type QuestRouteProps = Readonly<{
  access: AccessContext
  arrange?: boolean
  browse?: boolean
  filters?: QuestListFilters | undefined
  /** Optional custom heading node that replaces the default PageHeading. */
  heading?: ReactNode
  kind: QuestRouteKind
  page?: number
  trashPage?: number
}>

const routeCopy = {
  cleared: {
    description:
      "Review completed tasks and reopen anything that still needs attention.",
    emptyDescription:
      "Completed tasks gather here with their completion time and can be reopened without losing their history.",
    emptyTitle: "No tasks have been completed",
    eyebrow: "Archive",
    title: "Completed",
  },
  quests: {
    description: undefined,
    emptyDescription: "Create a task to see it here.",
    emptyTitle: "No open tasks",
    eyebrow: "Workspace",
    title: "All tasks",
  },
  today: {
    description:
      "Open tasks starting today, due today, or overdue in the workspace calendar.",
    emptyDescription:
      "No open task starts today or is due by the end of the workspace day.",
    emptyTitle: "You're all caught up",
    eyebrow: "Today",
    title: "Today",
  },
} as const

const filteredCopy = {
  emptyDescription:
    "No task matches the current search and filters. Adjust them or reset to see the full list again.",
  emptyTitle: "No tasks match these filters",
} as const

export async function QuestRoute({
  access,
  arrange = false,
  browse = false,
  filters,
  heading,
  kind,
  page = 1,
  trashPage = 1,
}: QuestRouteProps) {
  const copy = routeCopy[kind]
  const now = new Date()
  const gateId = filters?.gateId

  // "View Tasks" on a List opens /quests?gateId=… : that List's open tasks.
  if (
    kind === "quests" &&
    !browse &&
    gateId &&
    gateId !== "any" &&
    gateId !== "none"
  ) {
    return (
      <GateTasksView access={access} gateId={gateId} now={now} page={page} />
    )
  }

  if (kind === "quests" && !browse) {
    const [active, deleted, gates, settings, facets] = await Promise.all([
      getQuestList(access, "active", {
        limit: questPageSize + 1,
        now,
        offset: (page - 1) * questPageSize,
      }),
      getQuestList(access, "deleted", {
        includeLabelBadges: false,
        limit: questPageSize + 1,
        now,
        offset: (trashPage - 1) * questPageSize,
      }),
      getGateList(access, "active"),
      getUserSettings(access),
      getHomeFacets(access, now),
    ])
    const gateOptions = gates.map((gate) => ({ id: gate.id, name: gate.name }))
    const addedToday = await getTasksAddedToday(access, now, settings.timezone)
    const activeHasNextPage = active.length > questPageSize
    const trashHasNextPage = deleted.length > questPageSize

    return (
      <div className="quest-studio-page">
        <QuestActiveBoard
          addedToday={addedToday}
          customTypes={facets.types.flatMap((facet) =>
            facet.taskType === "custom" && facet.customType
              ? [facet.customType]
              : [],
          )}
          activeHasNextPage={activeHasNextPage}
          activePage={page}
          deletedQuests={deleted.slice(0, questPageSize)}
          gates={gateOptions}
          quests={active.slice(0, questPageSize)}
          referenceNow={now.toISOString()}
          timezone={settings.timezone}
          trashHasNextPage={trashHasNextPage}
          trashPage={trashPage}
        />
      </div>
    )
  }

  const activeFilters = filters ?? defaultQuestFilters
  // Today and Cleared own their lifecycle. Ignore any hand-authored status
  // parameter and only report filters that can actually narrow these views.
  const fixedViewFilters = {
    ...activeFilters,
    status: defaultQuestFilters.status,
  } satisfies QuestListFilters
  const filtered = isQuestFiltered(fixedViewFilters)
  const mode = kind === "quests" ? "active" : kind
  const arranging = mode === "active" && arrange && !filtered && page === 1
  const listLimit = arranging ? questManualOrderLimit : questPageSize

  const [quests, gates, labels, parentOptions, settings] = await Promise.all([
    getQuestList(access, mode, {
      filters: fixedViewFilters,
      limit: listLimit + 1,
      now,
      offset: (page - 1) * questPageSize,
    }),
    getGateList(access, "active"),
    getLabelList(access),
    getQuestParentOptions(access),
    getUserSettings(access),
  ])
  const gateOptions = gates.map((gate) => ({ id: gate.id, name: gate.name }))
  const labelOptions = labels.map((label) => ({
    colorToken: label.colorToken,
    id: label.id,
    name: label.name,
    version: label.version,
  }))
  const storageAvailable = attachmentStorageAvailable()
  const hasNextPage = quests.length > listLimit
  const visibleQuests = quests.slice(
    0,
    arranging && !hasNextPage ? listLimit : questPageSize,
  )
  const attachmentsByQuest = await getAttachmentsByQuest(
    access,
    visibleQuests.map((q) => q.id),
  )
  return (
    <div className="grid gap-section">
      {heading ?? (
        <PageHeading
          actions={
            <Badge variant="outline">{visibleQuests.length} visible</Badge>
          }
          {...(copy.description ? { description: copy.description } : {})}
          eyebrow={copy.eyebrow}
          title={copy.title}
        />
      )}
      {mode === "active" ? (
        <div className="flex flex-wrap gap-2">
          <Button asChild variant="outline">
            <Link href="/quests">New task</Link>
          </Button>
          <Button asChild variant="outline">
            <Link href="/cleared">Completed</Link>
          </Button>
          {arranging ? (
            <Button asChild variant="outline">
              <Link href="/quests?view=all">Back to all tasks</Link>
            </Button>
          ) : !filtered && quests.length > 1 ? (
            <Button asChild variant="outline">
              <Link href="/quests?view=all&arrange=1">Arrange all tasks</Link>
            </Button>
          ) : null}
        </div>
      ) : null}
      {arranging && !hasNextPage ? null : (
        <QuestFilterBar
          filters={fixedViewFilters}
          gates={gateOptions}
          isFiltered={filtered}
          labels={labelOptions}
          showStatus={false}
        />
      )}
      {arranging && hasNextPage ? (
        <p>
          Manual ordering supports up to {questManualOrderLimit} open tasks.
        </p>
      ) : null}
      <QuestList
        attachmentsByQuest={attachmentsByQuest}
        cacheOffline={
          mode === "active" && !filtered && page === 1 && !hasNextPage
        }
        emptyDescription={
          filtered ? filteredCopy.emptyDescription : copy.emptyDescription
        }
        emptyTitle={filtered ? filteredCopy.emptyTitle : copy.emptyTitle}
        gates={gateOptions}
        labels={labelOptions}
        mode={mode}
        parentOptions={parentOptions}
        quests={visibleQuests}
        referenceNow={now.toISOString()}
        reorderable={arranging && !hasNextPage}
        storageAvailable={storageAvailable}
        timezone={settings.timezone}
      />
      <QuestPagination hasNextPage={hasNextPage} page={page} />
    </div>
  )
}

async function GateTasksView({
  access,
  gateId,
  now,
  page,
}: Readonly<{
  access: AccessContext
  gateId: string
  now: Date
  page: number
}>) {
  const [quests, activeGates, archivedGates, labels, parentOptions, settings] =
    await Promise.all([
      getQuestList(access, "active", {
        filters: { ...defaultQuestFilters, gateId },
        limit: questPageSize + 1,
        now,
        offset: (page - 1) * questPageSize,
      }),
      getGateList(access, "active"),
      getGateList(access, "archived"),
      getLabelList(access),
      getQuestParentOptions(access),
      getUserSettings(access),
    ])
  const gate = [...activeGates, ...archivedGates].find(
    (candidate) => candidate.id === gateId,
  )
  if (!gate) notFound()

  const gateOptions = activeGates.map(({ id, name }) => ({ id, name }))
  const labelOptions = labels.map((label) => ({
    colorToken: label.colorToken,
    id: label.id,
    name: label.name,
    version: label.version,
  }))
  const hasNextPage = quests.length > questPageSize
  const visibleQuests = quests.slice(0, questPageSize)
  const attachmentsByQuest = await getAttachmentsByQuest(
    access,
    visibleQuests.map((q) => q.id),
  )
  const completedHref = `/cleared?gateId=${gate.id}` as Route

  return (
    <div className="grid gap-section">
      <PageHeading
        actions={
          <Badge variant="outline">
            {visibleQuests.length} open{hasNextPage ? "+" : ""}
          </Badge>
        }
        description={
          gate.description ||
          "Open tasks in this list. Completed ones are kept under Completed."
        }
        eyebrow={gate.archivedAt ? "Archived list" : "List"}
        title={gate.name}
      />
      <div className="flex flex-wrap gap-2">
        <Button asChild variant="outline">
          <Link href="/gates">
            <ArrowLeft aria-hidden="true" /> All lists
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link href={completedHref}>
            <CheckCheck aria-hidden="true" /> Completed in this list
          </Link>
        </Button>
      </div>
      <QuestList
        attachmentsByQuest={attachmentsByQuest}
        emptyDescription="Add a task and choose this list to see it here."
        emptyTitle="No open tasks in this list"
        gates={gateOptions}
        labels={labelOptions}
        mode="active"
        parentOptions={parentOptions}
        quests={visibleQuests}
        referenceNow={now.toISOString()}
        storageAvailable={attachmentStorageAvailable()}
        timezone={settings.timezone}
      />
      <QuestPagination hasNextPage={hasNextPage} page={page} />
    </div>
  )
}
