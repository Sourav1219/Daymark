"use client"

import { useState, useTransition } from "react"
import { Tag } from "lucide-react"
import { toast } from "sonner"

import { MutationSubmitButton } from "@/components/system/mutation-submit-button"
import {
  createLabelAction,
  deleteLabelAction,
  setQuestLabelsAction,
} from "@/features/labels/application/actions"
import { labelColorTokens } from "@/features/labels/domain/types"
import type { QuestView } from "@/features/quests/domain/types"

type QuestLabelOption = Readonly<{
  id: string
  name: string
  colorToken: string
  version?: number | undefined
}>

const colorNames: Record<string, string> = {
  "mana-violet": "Violet",
  "spectral-cyan": "Cyan",
  "status-danger": "Red",
  "status-success": "Green",
  "status-warning": "Amber",
  "system-blue": "Blue",
}

const labelDotStyles: Record<string, string> = {
  "mana-violet": "bg-mana-violet",
  "spectral-cyan": "bg-spectral-cyan",
  "status-danger": "bg-danger",
  "status-success": "bg-success",
  "status-warning": "bg-warning",
  "system-blue": "bg-system-blue",
}

/**
 * Attach/detach Labels on a Quest. Submitting replaces the Quest's full
 * label set through the label feature's server action.
 */
export function QuestLabelControl({
  labels,
  quest,
}: Readonly<{ labels: readonly QuestLabelOption[]; quest: QuestView }>) {
  const assignedIds = new Set(quest.labels.map((label) => label.id))
  const [newName, setNewName] = useState("")
  const [newColor, setNewColor] = useState<string>("system-blue")
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function createLabel() {
    const formData = new FormData()
    formData.set("name", newName)
    formData.set("colorToken", newColor)
    startTransition(async () => {
      const result = await createLabelAction(formData)
      if (result.ok) {
        setNewName("")
        toast.success("Label created. Tick it to attach it to this task.")
      } else {
        toast.error(result.error.fieldErrors?.name?.[0] ?? result.error.message)
      }
    })
  }

  function deleteLabel(label: QuestLabelOption) {
    if (label.version === undefined) return
    const version = label.version
    startTransition(async () => {
      const result = await deleteLabelAction({
        expectedVersion: version,
        labelId: label.id,
      })
      setConfirmingId(null)
      if (result.ok) toast.success(`Deleted the “${label.name}” Label`)
      else toast.error(result.error.message)
    })
  }

  async function submitLabels(formData: FormData) {
    const result = await setQuestLabelsAction(formData)

    if (result.ok) {
      toast.success(
        result.data.assigned === 0
          ? "Labels detached from the task"
          : `Saved ${result.data.assigned} Label${result.data.assigned === 1 ? "" : "s"} on the task`,
      )
    } else {
      toast.error(result.error.message)
    }
  }

  return (
    <details>
      <summary className="motion-interactive w-fit cursor-pointer rounded-control px-2 py-1 text-sm font-medium text-system-blue hover:text-spectral-cyan focus-visible:outline-none">
        <Tag aria-hidden="true" />
        Labels
      </summary>
      <form
        action={submitLabels}
        className="mt-3 grid gap-3 rounded-panel border border-border-soft bg-surface-inset p-4"
      >
        <input name="questId" type="hidden" value={quest.id} />
        <input name="expectedVersion" type="hidden" value={quest.version} />
        <fieldset className="grid gap-2">
          <legend className="mb-2 text-sm font-medium">Assign labels</legend>
          {labels.length === 0 ? (
            <p className="text-sm text-ink-muted">
              Create your first label below.
            </p>
          ) : (
            labels.map((label) => (
              <div
                className="flex items-center justify-between gap-2"
                key={label.id}
              >
                <label className="flex cursor-pointer items-center gap-2.5 text-sm">
                  <input
                    className="size-4 accent-system-blue"
                    defaultChecked={assignedIds.has(label.id)}
                    name="labelIds"
                    type="checkbox"
                    value={label.id}
                  />
                  <span
                    aria-hidden="true"
                    className={`size-2 rounded-full ${labelDotStyles[label.colorToken] ?? "bg-border-strong"}`}
                  />
                  {label.name}
                </label>
                {label.version === undefined ? null : confirmingId ===
                  label.id ? (
                  <span className="flex items-center gap-2 text-xs">
                    <button
                      className="font-semibold text-danger disabled:opacity-60"
                      disabled={pending}
                      onClick={() => deleteLabel(label)}
                      type="button"
                    >
                      Confirm delete
                    </button>
                    <button
                      className="text-ink-muted"
                      onClick={() => setConfirmingId(null)}
                      type="button"
                    >
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button
                    aria-label={`Delete the ${label.name} Label`}
                    className="text-xs text-ink-muted hover:text-danger"
                    onClick={() => setConfirmingId(label.id)}
                    type="button"
                  >
                    Delete
                  </button>
                )}
              </div>
            ))
          )}
        </fieldset>
        {labels.length > 0 && (
          <div className="flex justify-end">
            <MutationSubmitButton
              idleLabel="Save labels"
              pendingLabel="Saving labels"
            />
          </div>
        )}
      </form>
      <div className="mt-3 grid gap-2 rounded-panel border border-border-soft bg-surface-inset p-4">
        <p className="text-sm font-medium">New label</p>
        <div className="flex flex-wrap items-center gap-2">
          <input
            aria-label="New label name"
            className="min-h-10 min-w-0 flex-1 rounded-control border border-border-soft bg-background px-3 text-base"
            maxLength={60}
            onChange={(event) => setNewName(event.target.value)}
            placeholder="e.g. Urgent"
            type="text"
            value={newName}
          />
          <select
            aria-label="New label colour"
            className="min-h-10 rounded-control border border-border-soft bg-background px-2 text-base"
            onChange={(event) => setNewColor(event.target.value)}
            value={newColor}
          >
            {labelColorTokens.map((token) => (
              <option key={token} value={token}>
                {colorNames[token]}
              </option>
            ))}
          </select>
          <button
            className="min-h-10 rounded-control bg-system-blue px-4 text-sm font-semibold text-primary-foreground disabled:opacity-60"
            disabled={pending || newName.trim().length === 0}
            onClick={createLabel}
            type="button"
          >
            {pending ? "Saving…" : "Add label"}
          </button>
        </div>
      </div>
    </details>
  )
}
