"use client"

import { useRef, useState, useTransition, type ReactElement } from "react"
import { Trash2 } from "lucide-react"
import { toast } from "sonner"
import { useRouter } from "next/navigation"
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog"
import { Button } from "@/components/ui/button"
import {
  emptyTrashAction,
  permanentlyDeleteQuestAction,
} from "@/features/quests/application/actions"
import { formatTaskTypeLabel } from "@/features/quests/domain/classification"
import type { QuestView } from "@/features/quests/domain/types"
import { isSameZonedDate } from "@/features/reminders/domain/timezone"
import type { DeletedTaskNotice } from "./task-deleted-popup"
import { useSheetDismiss } from "./use-sheet-dismiss"

function deletionTime(value: string, now: string, timezone: string) {
  const deleted = new Date(value)
  const today = isSameZonedDate(deleted, new Date(now), timezone)
  const label = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    ...(!today && { month: "short", day: "numeric" }),
    hour: "numeric",
    minute: "2-digit",
  }).format(deleted)
  return today ? `Deleted at ${label}` : `Deleted ${label}`
}

// Keep the existing row in the transition until the sheet and row exit together.
async function exitDeletedRow(id: string) {
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
  const row = document.querySelector<HTMLElement>(
    `[data-quest-order-id="${id}"]`,
  )
  if (!row?.animate || !row.parentElement) return
  const gap = parseFloat(getComputedStyle(row.parentElement).rowGap) || 0
  const height = row.offsetHeight
  const animation = row.animate(
    [
      {
        height: height + "px",
        opacity: 1,
        transform: "none",
        marginBottom: "0px",
      },
      {
        height: height + "px",
        opacity: 0,
        transform: "scale(.965)",
        marginBottom: "0px",
        offset: 0.45,
      },
      {
        height: "0px",
        opacity: 0,
        transform: "scale(.965)",
        marginBottom: -gap + "px",
      },
    ],
    { duration: 340, easing: "ease-in-out", fill: "forwards" },
  )
  await animation.finished.catch(() => {})
}

type Snapshot = Readonly<{ count: number; revision: string }>

export function DeleteAllTasks({ snapshot }: { snapshot: Snapshot }) {
  return (
    <PermanentDeleteSheet key={snapshot.revision} snapshot={snapshot}>
      <button type="button" className="trash-delete-all">
        <Trash2 size={16} aria-hidden="true" /> Delete all tasks
      </button>
    </PermanentDeleteSheet>
  )
}

type SheetProps = { children: ReactElement } & (
  | { snapshot: Snapshot }
  | {
      onDeleted: (task: DeletedTaskNotice) => void
      quest: QuestView
      referenceNow: string
      timezone: string
    }
)

export function PermanentDeleteSheet(props: Readonly<SheetProps>) {
  const bulk = "snapshot" in props
  const count = bulk ? props.snapshot.count : 1
  const [open, setOpen] = useState(false)
  const [error, setError] = useState("")
  const [pending, startTransition] = useTransition()
  const sheet = useRef<HTMLDivElement>(null)
  const router = useRouter()
  const { dismiss, sheetProps, leaveThen } = useSheetDismiss({
    disabled: pending,
    dragFrom: ".permanent-delete-dialog__heading",
    onClose: () => setOpen(false),
    open,
  })

  function confirm() {
    if (pending) return
    if (!navigator.onLine) {
      setError("Connect to the internet before permanently deleting tasks.")
      return
    }
    setError("")
    startTransition(async () => {
      try {
        if (bulk) {
          const result = await emptyTrashAction(props.snapshot.revision)
          if (!result.ok) {
            if (result.error.code === "CONFLICT") {
              setOpen(false)
              toast.error(result.error.message, { id: "empty-trash-conflict" })
              leaveThen(() => router.refresh())
            } else {
              setError(result.error.message)
            }
            return
          }
          setOpen(false)
          leaveThen(() => router.replace("/trash"))
          return
        }
        const { quest, onDeleted } = props
        const result = await permanentlyDeleteQuestAction({
          expectedVersion: quest.version,
          questId: quest.id,
        })
        if (!result.ok) {
          setError(result.error.message)
          return
        }
        setOpen(false)
        await exitDeletedRow(quest.id)
        onDeleted({ id: result.data.id, kind: "permanent", title: quest.title })
        leaveThen(() => router.refresh())
      } catch {
        setError("Couldn’t confirm deletion. Refresh to check the task.")
      }
    })
  }

  return (
    <AlertDialog
      open={open}
      onOpenChange={(next) => {
        if (pending) return
        if (next) {
          setError("")
          if (bulk) toast.dismiss("empty-trash-conflict")
        }
        setOpen(next)
      }}
    >
      <AlertDialogTrigger asChild>{props.children}</AlertDialogTrigger>
      <AlertDialogContent
        ref={sheet}
        className="permanent-delete-dialog"
        disableDefaultOverlayBlur
        overlayClassName="permanent-delete-dialog__overlay"
        onOverlayClick={() => {
          if (!pending) dismiss(sheet.current)
        }}
        placement="viewport"
        portalContainer={
          typeof document === "undefined"
            ? null
            : document.getElementById("app-device-viewport")
        }
        {...sheetProps}
      >
        <AlertDialogTitle className="permanent-delete-dialog__heading">
          {bulk ? "Empty Trash?" : "Delete task forever?"}
        </AlertDialogTitle>
        <div className="permanent-delete-dialog__body">
          <AlertDialogDescription asChild>
            <div>
              <div className="permanent-delete-dialog__task">
                <span
                  className="permanent-delete-dialog__icon"
                  aria-hidden="true"
                >
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path d="M5 6l1 13q.1 2 2 2h8q1.9 0 2-2l1-13M10 10v7M14 10v7" />
                    <path d="M3 6h18M9 6V4q0-1.5 1.5-1.5h3Q15 2.5 15 4v2" />
                  </svg>
                </span>
                {bulk ? (
                  <strong>
                    {count === 1
                      ? "1 task in Trash"
                      : `All ${count} tasks in Trash`}
                  </strong>
                ) : (
                  <div>
                    <strong>{props.quest.title}</strong>
                    <div
                      className="permanent-delete-dialog__meta"
                      data-type={props.quest.taskType}
                    >
                      <span>
                        {formatTaskTypeLabel(props.quest)}
                        {props.quest.deletedAt && (
                          <>
                            {" "}
                            ·{" "}
                            <time dateTime={props.quest.deletedAt}>
                              {deletionTime(
                                props.quest.deletedAt,
                                props.referenceNow,
                                props.timezone,
                              )}
                            </time>
                          </>
                        )}
                      </span>
                    </div>
                  </div>
                )}
              </div>
              <p>
                {bulk && count > 1
                  ? "These tasks will be permanently deleted. You won’t be able to restore them."
                  : "You won’t be able to restore this task."}
              </p>
            </div>
          </AlertDialogDescription>
          {error && <p role="alert">{error}</p>}
        </div>
        <div className="permanent-delete-dialog__footer">
          <AlertDialogCancel disabled={pending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={pending}
            onClick={confirm}
          >
            {pending
              ? "Deleting…"
              : bulk && count > 1
                ? "Delete all forever"
                : "Delete forever"}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  )
}
