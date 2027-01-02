"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { X } from "lucide-react"
import { toast } from "sonner"

import { useNewTask } from "@/components/shell/new-task-provider"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { useOptionalOffline } from "@/features/offline/components/offline-provider"
import { editQuestAction } from "@/features/quests/application/actions"
import {
  classificationAfterEdit,
  taskTypes,
} from "@/features/quests/domain/classification"
import { QuestFormFields } from "@/features/quests/components/quest-form-fields"
import { useSheetDismiss } from "@/features/quests/components/use-sheet-dismiss"
import { parseEditQuestForm } from "@/features/quests/validation/quest-validation"
import { homeQuestSnapshot } from "../domain/home-snapshot"
import type { TodayCard } from "../types"
import { prefersReducedMotion, useTaskSheetSteps } from "./use-task-sheet-steps"
import { fitTaskViewport } from "./fit-task-viewport"
import "@/app/styles/quest-studio.css"
import "@/app/styles/new-task-sheet.css"

export function EditTaskSheet({
  card,
  customTypes,
  timezone,
  onClose,
}: {
  card: TodayCard
  customTypes?: readonly string[] | undefined
  timezone: string
  onClose: () => void
}) {
  // The editor keeps the original version even if Home refreshes mid-edit.
  const quest = homeQuestSnapshot(card)
  const offline = useOptionalOffline()
  const feedback = useNewTask()
  const {
    step,
    hasTitle,
    sheetRef: sheet,
    cancelAdvance,
    advance,
    onClick,
    onInput,
    onScroll,
  } = useTaskSheetSteps(2, true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const exitTimer = useRef(0)
  const { dismiss, leaveThen, sheetProps } = useSheetDismiss({
    disabled: saving,
    open: true,
    onClose,
    onPullUp: step < 3 ? () => advance(3) : undefined,
    dragFrom: ".today-sheet__head, .today-sheet__grip",
  })

  useEffect(() => {
    toast.dismiss("home-task-saved")
    return () => window.clearTimeout(exitTimer.current)
  }, [])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving) return
    const data = new FormData(event.currentTarget)
    if (data.has("scheduleInvalid")) {
      setError("Choose a valid time range before saving.")
      return
    }
    data.set("questId", quest.id)
    data.set("expectedVersion", String(quest.version))
    // Preserve automatic classification when only the schedule changed.
    if (
      data.get("taskType") === quest.taskType &&
      (data.get("customType") || null) === quest.customType
    ) {
      data.delete("taskType")
      data.delete("customType")
    }
    const queued = !navigator.onLine || offline?.isOffline
    cancelAdvance()
    setSaving(true)
    setError("")
    try {
      if (queued) {
        if (!offline) throw new Error("Offline storage unavailable")
        const parsed = parseEditQuestForm(Object.fromEntries(data), timezone)
        if (!parsed.success) {
          advance(3)
          setError(
            parsed.error.issues[0]?.message ?? "Check your task details.",
          )
          setSaving(false)
          return
        }
        await offline.queueEdit(quest, data, timezone)
      } else {
        const result = await editQuestAction(null, data)
        if (!result?.ok) {
          advance(3)
          setError(
            (result?.error.fieldErrors &&
              Object.values(result.error.fieldErrors).flat()[0]) ||
              result?.error.message ||
              "Could not save changes.",
          )
          setSaving(false)
          return
        }
      }
      leaveThen(() => {
        const node = sheet.current
        const button = node?.querySelector<HTMLButtonElement>(
          ".quest-composer__submit",
        )
        if (!queued && feedback && node && button && !prefersReducedMotion()) {
          const title = String(data.get("title") ?? quest.title).trim()
          const classification = classificationAfterEdit(
            quest,
            title,
            String(data.get("description") ?? ""),
          )
          feedback.confirmUpdate({
            id: quest.id,
            date: null,
            title,
            origin: button.getBoundingClientRect(),
            taskType:
              taskTypes.find((type) => type === data.get("taskType")) ??
              classification.taskType,
            customType: String(
              data.get("customType") ?? classification.customType ?? "",
            ),
          })
          node.inert = true
          node.dataset.delivering = ""
          exitTimer.current = window.setTimeout(onClose, 340)
          return
        }
        onClose()
        toast.success(
          queued
            ? "Changes saved offline. Syncing when connected."
            : "Task updated",
          { id: "home-task-saved", duration: 2000 },
        )
      })
    } catch {
      advance(3)
      setError("Could not save changes. Your edits are still here. Try again.")
      setSaving(false)
    }
  }

  function close() {
    if (saving) return
    cancelAdvance()
    dismiss(sheet.current)
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <DialogContent
        {...sheetProps}
        ref={sheet}
        className="today-sheet task-editor"
        data-step={step}
        overlayClassName="today-sheet__overlay"
        portalContainer={document.getElementById("app-device-viewport")}
        onOpenAutoFocus={(event) => {
          event.preventDefault()
          sheet.current
            ?.querySelector<HTMLInputElement>('input[name="title"]')
            ?.focus({ preventScroll: true })
        }}
      >
        <div className="today-sheet__grip" aria-hidden="true" />
        <div className="today-sheet__head">
          <div>
            <DialogTitle className="today-sheet__title">Edit task</DialogTitle>
            <DialogDescription className="today-sheet__description">
              Choose a day or keep it flexible.
            </DialogDescription>
          </div>
          <button
            type="button"
            aria-label="Close editor"
            className="task-editor__close"
            disabled={saving}
            onClick={close}
          >
            <X size={20} />
          </button>
        </div>
        <div
          className="today-sheet__body"
          ref={fitTaskViewport}
          onInput={onInput}
          onClick={onClick}
          onScroll={onScroll}
        >
          <div className="quest-create-card scroll-mt-20" data-step={step}>
            <form
              className="grid gap-3.5"
              data-saving={saving || undefined}
              onSubmit={save}
              aria-busy={saving}
              inert={saving}
              onInput={() => setError("")}
              onKeyDown={(event) => {
                if (
                  (event.metaKey || event.ctrlKey) &&
                  (event.key === "Enter" || event.key === "NumpadEnter")
                ) {
                  event.preventDefault()
                  event.currentTarget.requestSubmit()
                }
              }}
            >
              <QuestFormFields
                variant="edit-sheet"
                defaults={quest}
                customTypes={customTypes}
                idPrefix="home-edit"
                timezone={timezone}
                inSheet
              />
              <div className="quest-create-card__footer">
                {error && <p role="alert">{error}</p>}
                <Button
                  type="submit"
                  className="quest-composer__submit"
                  aria-busy={saving}
                  data-pending-action={saving || undefined}
                  disabled={saving || !hasTitle}
                >
                  {saving ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
