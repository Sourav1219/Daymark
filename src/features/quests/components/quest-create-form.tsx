"use client"

import { useActionState, useCallback, useEffect, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { MutationSubmitButton } from "@/components/system/mutation-submit-button"
import {
  createQuestAction,
  type QuestActionState,
} from "@/features/quests/application/actions"
import {
  QuestFormFields,
  type QuestGateOption,
} from "@/features/quests/components/quest-form-fields"
import {
  TaskCreatedPopup,
  type CreatedTaskNotice,
} from "@/features/quests/components/task-created-popup"
import {
  suggestClassification,
  taskTypes,
  type TaskType,
} from "@/features/quests/domain/classification"
import { questHomeHref } from "@/features/quests/domain/quest-links"
import type { QuestView } from "@/features/quests/domain/types"
import { defaultTimezone } from "@/features/reminders/domain/timezone"
import { useOffline } from "@/features/offline/components/offline-provider"

const initialState: QuestActionState = null

/**
 * How much of the form a step-by-step host shows: 1 the title, 2 adds When,
 * 3 everything. Hidden parts stay in the form, so their defaults are still
 * sent and nothing typed is lost as the form grows.
 */
export type QuestFormStep = 1 | 2 | 3

export type CreatedQuest = {
  id: string
  date: string | null
  title: string
  taskType: TaskType
  customType: string
}

export function QuestCreateForm({
  customTypes,
  gates,
  initialDate,
  onAdded,
  onCreated,
  onOfflineQueued,
  step,
  submitDisabled = false,
  timezone = defaultTimezone,
}: Readonly<{
  /** Custom type names already in use, offered when Custom is picked. */
  customTypes?: readonly string[] | undefined
  gates?: readonly QuestGateOption[] | undefined
  initialDate?: string | undefined
  /** Told the title of each task saved, alongside the usual notice. */
  onAdded?: ((title: string) => void) | undefined
  /**
   * Called once a task is saved. When given, the host takes over the
   * confirmation (e.g. closing a sheet) and the full-screen notice is skipped.
   */
  onCreated?: ((task: CreatedQuest) => void) | undefined
  onOfflineQueued?: ((quest: QuestView) => void) | undefined
  /** For a step-by-step host; leave out to show the whole form. */
  step?: QuestFormStep | undefined
  /** Holds Create back, e.g. until a title is typed. */
  submitDisabled?: boolean | undefined
  timezone?: string | undefined
}>) {
  const [state, formAction, saving] = useActionState(
    createQuestAction,
    initialState,
  )
  const [createdTask, setCreatedTask] = useState<CreatedTaskNotice | null>(null)
  const submittingRef = useRef(false)
  const handledId = useRef<string | null>(null)
  const submitted = useRef<
    Pick<CreatedQuest, "title" | "taskType" | "customType">
  >({ title: "New task", taskType: "personal", customType: "" })
  const onCreatedRef = useRef(onCreated)
  const onAddedRef = useRef(onAdded)
  useEffect(() => {
    onCreatedRef.current = onCreated
    onAddedRef.current = onAdded
  })
  const { queueCreate } = useOffline()
  const router = useRouter()

  useEffect(() => {
    if (state?.ok && handledId.current !== state.data.id) {
      handledId.current = state.data.id
      // The action already revalidates Today. A second refresh while the
      // sheet is popping its history entry can undo the new card's scroll.
      if (!onCreatedRef.current) {
        router.refresh()
        router.prefetch(questHomeHref(state.data.id, state.data.date))
      }
      onAddedRef.current?.(submitted.current.title)
      if (onCreatedRef.current) {
        onCreatedRef.current({
          date: state.data.date ?? null,
          id: state.data.id,
          ...submitted.current,
        })
      } else
        setCreatedTask({
          date: state.data.date,
          id: state.data.id,
          title: submitted.current.title,
          version: state.data.version,
        })
    }
    if (state) {
      submittingRef.current = false
    }
  }, [router, state])

  const dismissCreatedTask = useCallback(() => setCreatedTask(null), [])

  useEffect(() => {
    function focusNewQuest() {
      if (window.location.hash === "#create-quest-title") {
        document.getElementById("create-quest-title")?.focus()
      }
    }

    focusNewQuest()
    window.addEventListener("hashchange", focusNewQuest)
    return () => window.removeEventListener("hashchange", focusNewQuest)
  }, [])

  async function submitQuest(formData: FormData) {
    if (submittingRef.current) return

    // The When field flags a window that cannot be saved (To before From,
    // or already past); its note says what to fix, so hold the save back.
    if (formData.get("scheduleInvalid")) {
      document
        .querySelector<HTMLInputElement>(".quest-when [aria-invalid='true']")
        ?.focus()
      return
    }

    submittingRef.current = true
    const title = String(formData.get("title") ?? "").trim() || "New task"
    submitted.current = {
      title,
      taskType:
        taskTypes.find((type) => type === formData.get("taskType")) ??
        suggestClassification(title, String(formData.get("description") ?? ""))
          .taskType,
      customType: String(formData.get("customType") ?? ""),
    }

    if (navigator.onLine) {
      formAction(formData)
      return
    }

    try {
      const quest = await queueCreate(formData)
      onOfflineQueued?.(quest)
      toast.success("Task creation queued for reconnection")
    } catch {
      toast.error("The offline task could not be saved locally.")
    } finally {
      submittingRef.current = false
    }
  }

  return (
    <>
      {createdTask ? (
        <TaskCreatedPopup
          key={createdTask.id}
          onDismiss={dismissCreatedTask}
          task={createdTask}
        />
      ) : null}
      <div className="quest-create-card scroll-mt-20" data-step={step}>
        <form
          action={submitQuest}
          aria-busy={saving}
          data-saving={
            (step !== undefined && (saving || state?.ok)) || undefined
          }
          className="grid gap-3.5"
          key={state?.ok && step === undefined ? state.data.id : "create-quest"}
          // Keep the submitted sheet intact until its exit finishes.
          onReset={
            step === undefined ? undefined : (event) => event.preventDefault()
          }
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
            customTypes={customTypes}
            fieldErrors={
              state && !state.ok ? state.error.fieldErrors : undefined
            }
            gates={gates}
            idPrefix="create-quest"
            initialDate={initialDate}
            inSheet={step !== undefined}
            timezone={timezone}
            variant="create"
          />
          {state && !state.ok ? (
            <p aria-live="polite" className="text-sm text-danger" role="alert">
              {state.error.message}
            </p>
          ) : null}
          <div className="quest-create-card__footer">
            <MutationSubmitButton
              className="quest-composer__submit"
              disabled={submitDisabled}
              idleLabel="Create Task"
              pendingLabel={
                step === undefined ? "Creating Task" : "Create Task"
              }
            />
          </div>
        </form>
      </div>
    </>
  )
}
