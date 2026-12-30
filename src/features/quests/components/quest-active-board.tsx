"use client"

import { useEffect, useRef, useState } from "react"
import { ChevronLeft, Trash2 } from "lucide-react"

import { QuestCreateForm } from "@/features/quests/components/quest-create-form"
import { QuestPagination } from "@/features/quests/components/quest-pagination"
import type { AttachmentView } from "@/features/attachments/domain/types"
import type {
  QuestGateOption,
  QuestParentOption,
} from "@/features/quests/components/quest-form-fields"
import {
  QuestList,
  type QuestLabelOption,
} from "@/features/quests/components/quest-list"
import type { QuestView } from "@/features/quests/domain/types"
import { useOffline } from "@/features/offline/components/offline-provider"

type QuestActiveBoardProps = Readonly<{
  /** Custom type names already in use, offered when Custom is picked. */
  customTypes?: readonly string[] | undefined
  attachmentsByQuest?:
    Readonly<Record<string, readonly AttachmentView[]>> | undefined
  activePage?: number | undefined
  /** Tasks added today and the latest one's title, for the header line. */
  addedToday?: Readonly<{ count: number; lastTitle: string | null }> | undefined
  activeHasNextPage?: boolean | undefined
  deletedQuests?: readonly QuestView[] | undefined
  gates?: readonly QuestGateOption[] | undefined
  labels?: readonly QuestLabelOption[] | undefined
  parentOptions?: readonly QuestParentOption[] | undefined
  quests?: readonly QuestView[] | undefined
  referenceNow?: string | undefined
  storageAvailable?: boolean | undefined
  timezone?: string | undefined
  trashPage?: number | undefined
  trashHasNextPage?: boolean | undefined
}>

export function QuestActiveBoard({
  activeHasNextPage = false,
  activePage = 1,
  addedToday = { count: 0, lastTitle: null },
  attachmentsByQuest = {},
  customTypes,
  deletedQuests = [],
  gates = [],
  labels = [],
  parentOptions = [],
  quests = [],
  referenceNow = new Date().toISOString(),
  storageAvailable = false,
  timezone = "UTC",
  trashHasNextPage = false,
  trashPage = 1,
}: QuestActiveBoardProps) {
  // A task just added shows in the line at once, before the page reloads;
  // once the server's count passes what it was, the server's numbers win.
  const [justAdded, setJustAdded] = useState<{
    before: number
    title: string
  } | null>(null)
  const showingJustAdded = Boolean(
    justAdded && addedToday.count <= justAdded.before,
  )
  const addedCount = showingJustAdded
    ? (justAdded?.before ?? 0) + 1
    : addedToday.count
  const lastTitle = showingJustAdded
    ? (justAdded?.title ?? null)
    : addedToday.lastTitle

  // A later Trash page (?trashPage=2) opens straight into Trash.
  const [activeTab, setActiveTab] = useState<"create" | "trash">(() =>
    trashPage > 1 ? "trash" : "create",
  )
  const headingRef = useRef<HTMLHeadingElement>(null)
  const switched = useRef(false)
  const trashCount = deletedQuests.length
  const trashLabel =
    trashCount === 0
      ? "Trash is empty"
      : `${trashCount}${trashHasNextPage ? "+" : ""} ${trashCount === 1 && !trashHasNextPage ? "task" : "tasks"}`

  // After switching between New task and Trash, move focus to the new
  // heading so the change is announced and keyboard users start there.
  useEffect(() => {
    if (switched.current) headingRef.current?.focus()
  }, [activeTab])

  function show(view: "create" | "trash") {
    switched.current = true
    setActiveTab(view)
  }
  const { isOffline, pendingCount, snapshotQuests } = useOffline()

  useEffect(() => {
    if (
      !activeHasNextPage &&
      activePage === 1 &&
      !isOffline &&
      pendingCount === 0
    ) {
      void snapshotQuests(quests).catch(() => {})
    }
  }, [
    activeHasNextPage,
    activePage,
    isOffline,
    pendingCount,
    quests,
    snapshotQuests,
  ])

  function rememberOfflineQuest() {
    show("create")
  }

  return (
    <div className="quest-studio">
      {activeTab === "create" ? (
        <header className="quest-overview" data-view="create">
          <div className="quest-overview__copy">
            <h1 ref={headingRef} tabIndex={-1}>
              New task
            </h1>
            <p aria-live="polite" className="quest-overview__added">
              {addedCount === 0 || !lastTitle ? (
                "Nothing added yet today"
              ) : (
                <>
                  <span className="quest-overview__added-count">
                    {addedCount} added today ·
                  </span>{" "}
                  last:{" "}
                  <b
                    className="quest-overview__added-title"
                    data-fresh={showingJustAdded}
                    key={lastTitle}
                  >
                    {lastTitle}
                  </b>
                </>
              )}
            </p>
          </div>
          <button
            aria-label={trashCount ? `Trash, ${trashLabel}` : "Trash, empty"}
            className="quest-overview__trash"
            id="quest-trash-tab"
            onClick={() => show("trash")}
            type="button"
          >
            <Trash2 aria-hidden="true" />
            {trashCount > 0 ? (
              <span aria-hidden="true" className="quest-overview__count">
                {trashCount}
                {trashHasNextPage ? "+" : ""}
              </span>
            ) : null}
          </button>
        </header>
      ) : (
        <header className="quest-overview" data-view="trash">
          <button
            aria-label="Back to New task"
            className="quest-overview__back"
            id="quest-create-tab"
            onClick={() => show("create")}
            type="button"
          >
            <ChevronLeft aria-hidden="true" />
          </button>
          <div className="quest-overview__copy">
            <h1 ref={headingRef} tabIndex={-1}>
              Trash
            </h1>
            <p className="quest-overview__sub">{trashLabel}</p>
          </div>
        </header>
      )}

      <section
        aria-label="New task"
        className="quest-studio__panel"
        hidden={activeTab !== "create"}
        id="quest-create-panel"
      >
        <QuestCreateForm
          customTypes={customTypes}
          gates={gates}
          onAdded={(title) =>
            setJustAdded({ before: addedToday.count, title: title.trim() })
          }
          onOfflineQueued={rememberOfflineQuest}
          timezone={timezone}
        />
      </section>

      <section
        aria-label="Trash"
        className="quest-studio__panel"
        hidden={activeTab !== "trash"}
        id="quest-trash-panel"
      >
        <QuestList
          attachmentsByQuest={attachmentsByQuest}
          emptyDescription="Tasks moved to Trash appear here. A task can only be restored on the day it was deleted."
          emptyTitle="Trash is empty"
          gates={gates}
          labels={labels}
          mode="deleted"
          parentOptions={parentOptions}
          quests={deletedQuests}
          referenceNow={referenceNow}
          storageAvailable={storageAvailable}
          timezone={timezone}
        />
        <QuestPagination
          hasNextPage={trashHasNextPage}
          page={trashPage}
          paramName="trashPage"
        />
      </section>
    </div>
  )
}
