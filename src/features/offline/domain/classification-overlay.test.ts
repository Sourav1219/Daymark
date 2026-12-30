import { describe, expect, it } from "vitest"
import { applyOfflineClassifications } from "./classification-overlay"
import type { QuestView } from "@/features/quests/domain/types"
import type { OfflineMutation } from "./types"
import { offlineMutationRequestSchema } from "../validation/offline-mutation-validation"

const quest = {
  id: "task",
  title: "Buy detergent",
  description: "",
  taskType: "personal",
  customType: null,
  typeManual: false,
} as unknown as QuestView

const common = {
  conflict: null,
  createdAt: "2026-09-05T00:00:00Z",
  id: "mutation",
  scopeKey: "scope",
  status: "pending",
  workspaceId: "workspace",
} as const

describe("offline classification", () => {
  it("shows queued schedule edits in the task timezone and supports returning to Anytime", () => {
    const edit = {
      ...common,
      type: "edit",
      timezone: "Asia/Kolkata",
      payload: {
        expectedVersion: 1,
        questId: quest.id,
        title: quest.title,
        description: "",
        startAt: "2026-12-31T09:00",
        dueAt: "2026-12-31T10:00",
        priority: "medium",
        parentTaskId: "",
        projectId: "",
        recurrenceRule: "",
      },
    } satisfies OfflineMutation
    const scheduled = applyOfflineClassifications([quest], [edit])
    expect(scheduled[0]).toMatchObject({
      startAt: "2026-12-31T03:30:00.000Z",
      dueAt: "2026-12-31T04:30:00.000Z",
    })
    const anytime = applyOfflineClassifications(scheduled, [
      { ...edit, payload: { ...edit.payload, startAt: "", dueAt: "" } },
    ])
    expect(anytime[0]).toMatchObject({ startAt: null, dueAt: null })
  })

  it("keeps manual corrections through later offline title edits", () => {
    const mutations: OfflineMutation[] = [
      {
        ...common,
        type: "classify",
        payload: {
          expectedVersion: 1,
          questId: "task",
          title: quest.title,
          taskType: "custom",
          customType: "Shopping",
        },
      },
      {
        ...common,
        type: "edit",
        payload: {
          expectedVersion: 1,
          questId: "task",
          title: "Revise calculus",
          description: "",
          dueAt: "",
          startAt: "",
          priority: "high",
          parentTaskId: "",
          projectId: "",
          recurrenceRule: "",
        },
      },
    ]
    expect(applyOfflineClassifications([quest], mutations)[0]).toMatchObject({
      taskType: "custom",
      customType: "Shopping",
      typeManual: true,
    })
  })

  it("validates queued classifications and rejects empty or invalid choices", () => {
    const request = {
      id: "00000000-0000-4000-8000-000000000001",
      workspaceId: "00000000-0000-4000-8000-000000000002",
      type: "classify",
      payload: {
        expectedVersion: 1,
        questId: "00000000-0000-4000-8000-000000000003",
        title: "Task",
        taskType: "study",
      },
    }
    expect(offlineMutationRequestSchema.safeParse(request).success).toBe(true)
    expect(
      offlineMutationRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, taskType: "urgent" },
      }).success,
    ).toBe(false)
    expect(
      offlineMutationRequestSchema.safeParse({
        ...request,
        payload: { ...request.payload, taskType: undefined },
      }).success,
    ).toBe(false)
  })
})
