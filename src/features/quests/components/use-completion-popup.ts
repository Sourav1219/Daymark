"use client"

import { useCallback, useEffect, useState, useTransition } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { reopenQuestAction } from "@/features/quests/application/actions"
import {
  taskCompletionUndoEvent,
  type TaskCompletionUndoEventDetail,
} from "@/features/quests/domain/quest-links"
import { triggerHaptic } from "@/lib/platform/platform-bridge"

type NoticePhase = "completed" | "celebrating" | "error" | "undone"

export function useCompletionPopup(
  task: { id: string; version: number } | undefined,
  onDismiss: () => void,
  initialPhase: "completed" | "celebrating",
) {
  const router = useRouter()
  const [phase, setPhase] = useState<NoticePhase>(initialPhase)
  const [pending, startTransition] = useTransition()

  const closePopup = useCallback(() => {
    onDismiss()
    if (phase === "undone") router.replace("/today")
  }, [onDismiss, phase, router])

  useEffect(() => {
    router.prefetch("/today")
  }, [router])

  useEffect(() => {
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && (!pending || phase === "undone")) {
        closePopup()
      }
    }

    window.addEventListener("keydown", dismissOnEscape)
    return () => window.removeEventListener("keydown", dismissOnEscape)
  }, [closePopup, pending, phase])

  const undoCompletion = useCallback(() => {
    if (!task || pending || phase === "undone") return

    function announceUndo(detail: TaskCompletionUndoEventDetail) {
      window.dispatchEvent(
        new CustomEvent<TaskCompletionUndoEventDetail>(
          taskCompletionUndoEvent,
          { detail },
        ),
      )
    }

    triggerHaptic("selection")
    setPhase("undone")
    announceUndo({ phase: "started", questId: task.id })

    startTransition(async () => {
      try {
        const result = await reopenQuestAction({
          expectedVersion: task.version,
          questId: task.id,
        })

        if (result.ok) {
          announceUndo({
            phase: "confirmed",
            questId: task.id,
            version: result.data.version,
          })
          router.refresh()
          return
        }

        announceUndo({ phase: "failed", questId: task.id })
        setPhase("error")
        toast.error(result.error.message)
      } catch {
        announceUndo({ phase: "failed", questId: task.id })
        setPhase("error")
        toast.error("The completion could not be undone. Please try again.")
      }
    })
  }, [pending, phase, router, task])

  return { closePopup, pending, phase, undoCompletion }
}
