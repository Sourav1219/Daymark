"use client"

import { useRef, useState, useTransition, type ReactElement } from "react"
import { flushSync } from "react-dom"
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

const shredDuration = 460
const shredSweep = 170

function shredCard(card: HTMLElement, layer: HTMLElement, delay: number) {
  const face = card.cloneNode(true) as HTMLElement
  face.removeAttribute("aria-labelledby")
  face.removeAttribute("data-quest-id")
  face.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"))

  // Clip each copy to one strip. Alternating drops give the cut a ragged edge.
  const drops = [34, 52, 40, 62, 46, 36, 56, 42, 60, 38, 50, 44]
  const width = 100 / drops.length
  for (const [index, drop] of drops.entries()) {
    const strip = face.cloneNode(true) as HTMLElement
    const left = index * width
    const tilt = index % 2 ? 4 : -4
    strip.style.clipPath = `inset(0 ${100 - left - width}% 0 ${left}%)`
    strip.style.transformOrigin = `${left + width / 2}% 50%`
    layer.append(strip)
    strip.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: "translateY(-3px) scaleX(.93)", opacity: 1, offset: 0.23 },
        {
          transform: `translateY(${drop * 0.4}px) rotate(${tilt}deg) scaleX(.8)`,
          opacity: 0.88,
          offset: 0.62,
        },
        {
          transform: `translateY(${drop}px) rotate(${tilt * 2}deg) scale(.6,.8)`,
          opacity: 0,
        },
      ],
      {
        delay: delay + (index * shredSweep) / (drops.length - 1),
        duration: shredDuration,
        easing: "ease-in",
        fill: "both",
      },
    )
  }
}

async function exitTrash(id?: string) {
  if (
    document.hidden ||
    !Element.prototype.animate ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  )
    return
  const list = document.querySelector<HTMLElement>(".trash-page .trash-groups")
  if (!list) return
  const row = id
    ? list.querySelector<HTMLElement>(`[data-quest-order-id="${id}"]`)
    : list
  if (!row?.parentElement) return

  const viewport = document
    .getElementById("main-content")
    ?.getBoundingClientRect()
  const cards = Array.from(
    row.querySelectorAll<HTMLElement>(".trash-row"),
  ).filter((card) => {
    const rect = card.getBoundingClientRect()
    return (
      rect.width &&
      rect.bottom > (viewport?.top ?? 0) &&
      rect.top < (viewport?.bottom ?? window.innerHeight)
    )
  })
  if (!cards.length) return

  const stagger = Math.min(75, 240 / Math.max(1, cards.length - 1))
  const end = shredDuration + shredSweep + stagger * (cards.length - 1)
  const layers: HTMLElement[] = []
  row.inert = true
  try {
    for (const [index, card] of cards.entries()) {
      const layer = document.createElement("div")
      layer.className = "trash-shreds"
      layer.inert = true
      layer.setAttribute("aria-hidden", "true")
      card.after(layer)
      layers.push(layer)
      shredCard(card, layer, stagger * index)
    }

    const gap = parseFloat(getComputedStyle(row.parentElement).rowGap) || 0
    const collapse = id ? { height: "0px", marginBottom: -gap + "px" } : {}
    const exit = row.animate(
      [
        { opacity: 1, height: row.offsetHeight + "px", marginBottom: "0px" },
        { opacity: 0, ...collapse },
      ],
      {
        delay: end - 110,
        duration: 210,
        easing: "ease-in-out",
        fill: "forwards",
      },
    )
    await exit.finished.catch(() => {})
    // The server refresh can reuse the list if new tasks arrived during the exit.
    window.setTimeout(() => exit.cancel(), 300)
  } finally {
    layers.forEach((layer) => layer.remove())
    row.inert = false
  }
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
          // Close the sheet while the action transition still holds the old list.
          flushSync(() => setOpen(false))
          await exitTrash()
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
        flushSync(() => setOpen(false))
        await exitTrash(quest.id)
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
