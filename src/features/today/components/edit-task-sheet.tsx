"use client"

import { useEffect, useRef, useState, type FormEvent } from "react"
import { X } from "lucide-react"
import { toast } from "sonner"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { useOptionalOffline } from "@/features/offline/components/offline-provider"
import { editQuestAction } from "@/features/quests/application/actions"
import { QuestFormFields } from "@/features/quests/components/quest-form-fields"
import { useSheetDismiss } from "@/features/quests/components/use-sheet-dismiss"
import { parseEditQuestForm } from "@/features/quests/validation/quest-validation"
import { loadNewTaskOptions } from "../application/home-actions"
import { homeQuestSnapshot } from "../domain/home-snapshot"
import type { TodayCard } from "../types"
import { fitTaskViewport } from "./fit-task-viewport"
import "@/app/styles/new-task-sheet.css"

export type TaskEdit = { card: TodayCard; scheduleOnly: boolean }

export function EditTaskSheet({
  edit,
  timezone,
  onClose,
}: {
  edit: TaskEdit
  timezone: string
  onClose: () => void
}) {
  // The editor keeps the original version even if Home refreshes mid-edit.
  const quest = homeQuestSnapshot(edit.card)
  const offline = useOptionalOffline()
  const sheet = useRef<HTMLDivElement>(null)
  const [quick, setQuick] = useState(edit.scheduleOnly)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [options, setOptions] =
    useState<Awaited<ReturnType<typeof loadNewTaskOptions>>>()
  const { dismiss, leaveThen, sheetProps } = useSheetDismiss({
    disabled: saving,
    open: true,
    onClose,
    dragFrom: ".today-sheet__head, .today-sheet__grip",
  })

  useEffect(() => {
    toast.dismiss("home-task-saved")
    if (quick || !navigator.onLine) return
    void loadNewTaskOptions()
      .then(setOptions)
      .catch(() => {})
  }, [quick])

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
    setSaving(true)
    setError("")
    try {
      if (queued) {
        if (!offline) throw new Error("Offline storage unavailable")
        const parsed = parseEditQuestForm(Object.fromEntries(data), timezone)
        if (!parsed.success) {
          setQuick(false)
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
          setQuick(false)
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
        onClose()
        toast.success(
          queued
            ? "Changes saved offline. Syncing when connected."
            : "Task updated",
          { id: "home-task-saved", duration: 2000 },
        )
      })
    } catch {
      setError("Could not save changes. Your edits are still here. Try again.")
      setSaving(false)
    }
  }

  function close() {
    if (!saving) dismiss(sheet.current)
  }
  const step = quick ? 2 : 3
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
          sheet.current?.focus({ preventScroll: true })
        }}
      >
        <div className="today-sheet__grip" aria-hidden="true" />
        <div className="today-sheet__head">
          <div>
            <DialogTitle className="today-sheet__title">
              {quick ? "Schedule task" : "Edit task"}
            </DialogTitle>
            <DialogDescription
              className={quick ? "today-sheet__description" : "sr-only"}
            >
              {quest.title}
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
        <div className="today-sheet__body" ref={fitTaskViewport}>
          <div className="quest-create-card" data-step={step}>
            <form
              onSubmit={save}
              aria-busy={saving}
              inert={saving}
              onInput={() => setError("")}
            >
              <QuestFormFields
                variant="edit-sheet"
                defaults={quest}
                gates={options?.gates}
                customTypes={options?.customTypes}
                idPrefix="home-edit"
                timezone={timezone}
                inSheet
              />
              {quick && (
                <button
                  type="button"
                  className="task-editor__more"
                  onClick={() => setQuick(false)}
                >
                  Edit all details
                </button>
              )}
              <div className="quest-create-card__footer">
                {error && <p role="alert">{error}</p>}
                <button
                  type="submit"
                  className="quest-composer__submit"
                  disabled={saving}
                >
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </div>
            </form>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}
