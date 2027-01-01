"use client"

import { useEffect, useState, type FormEvent } from "react"
import { X } from "lucide-react"
import { toast } from "sonner"

import { useNewTask } from "@/components/shell/new-task-provider"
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
import { loadNewTaskOptions } from "../application/home-actions"
import { homeQuestSnapshot } from "../domain/home-snapshot"
import type { TodayCard } from "../types"
import { prefersReducedMotion, useTaskSheetSteps } from "./use-task-sheet-steps"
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
  } = useTaskSheetSteps(edit.scheduleOnly ? 2 : 1, true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState("")
  const [options, setOptions] =
    useState<Awaited<ReturnType<typeof loadNewTaskOptions>>>()
  const { dismiss, leaveThen, sheetProps } = useSheetDismiss({
    disabled: saving,
    open: true,
    onClose,
    onPullUp: step < 3 ? () => advance(3) : undefined,
    dragFrom: ".today-sheet__head, .today-sheet__grip",
  })

  useEffect(() => {
    toast.dismiss("home-task-saved")
  }, [])

  useEffect(() => {
    if (step !== 3 || !navigator.onLine) return
    void loadNewTaskOptions()
      .then(setOptions)
      .catch(() => {})
  }, [step])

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
    const origin = event.currentTarget
      .querySelector<HTMLButtonElement>('button[type="submit"]')
      ?.getBoundingClientRect()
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
        onClose()
        if (!queued && feedback && origin && !prefersReducedMotion()) {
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
            origin,
            taskType:
              taskTypes.find((type) => type === data.get("taskType")) ??
              classification.taskType,
            customType: String(
              data.get("customType") ?? classification.customType ?? "",
            ),
          })
          return
        }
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
    if (!saving) dismiss(sheet.current)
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
          const focusTarget = edit.scheduleOnly
            ? sheet.current
            : sheet.current?.querySelector<HTMLInputElement>(
                'input[name="title"]',
              )
          focusTarget?.focus({ preventScroll: true })
        }}
      >
        <div className="today-sheet__grip" aria-hidden="true" />
        <div className="today-sheet__head">
          <div>
            <DialogTitle className="today-sheet__title">Edit task</DialogTitle>
            <DialogDescription className="today-sheet__description">
              {step === 1
                ? "Start with a title. You can set a time next."
                : "Choose a day or keep it flexible."}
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
          <div className="quest-create-card" data-step={step}>
            <form
              data-saving={saving || undefined}
              onSubmit={save}
              aria-busy={saving}
              inert={saving}
              onInput={() => setError("")}
            >
              <QuestFormFields
                variant="edit-sheet"
                defaults={quest}
                customTypes={options?.customTypes}
                idPrefix="home-edit"
                timezone={timezone}
                inSheet
              />
              <div className="quest-create-card__footer">
                {error && <p role="alert">{error}</p>}
                <button
                  type="submit"
                  className="quest-composer__submit"
                  data-pending-action={saving || undefined}
                  disabled={saving || !hasTitle}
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
