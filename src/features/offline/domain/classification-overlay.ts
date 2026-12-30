import { parseZonedLocalDateTime } from "@/features/reminders/domain/timezone"
import type { OfflineMutation } from "./types"
import { questPriorities, type QuestView } from "@/features/quests/domain/types"
import {
  classificationAfterEdit,
  taskTypes,
  resolveClassification,
} from "@/features/quests/domain/classification"

export function applyOfflineClassifications(
  quests: readonly QuestView[],
  mutations: readonly OfflineMutation[],
): QuestView[] {
  const byId = new Map(quests.map((quest) => [quest.id, quest]))
  for (const mutation of mutations) {
    if (mutation.type === "create") {
      byId.set(mutation.optimisticQuest.id, mutation.optimisticQuest)
      continue
    }
    const id = mutation.payload.questId
    const task = byId.get(id)
    if (!task) continue
    if (mutation.type === "delete") {
      byId.delete(id)
    } else if (mutation.type === "complete" || mutation.type === "reopen") {
      byId.set(id, {
        ...task,
        status: mutation.type === "complete" ? "completed" : "open",
        completedAt: mutation.type === "complete" ? mutation.createdAt : null,
      })
    } else if (mutation.type === "edit" || mutation.type === "classify") {
      const payload = mutation.payload
      const taskType = taskTypes.find((value) => value === payload.taskType)
      const priority =
        questPriorities.find((value) => value === payload.priority) ??
        task.priority
      const classification =
        mutation.type === "edit"
          ? classificationAfterEdit(
              task,
              payload.title,
              mutation.payload.description,
            )
          : resolveClassification(task)
      byId.set(id, {
        ...task,
        ...classification,
        priority,
        ...(mutation.type === "edit"
          ? {
              title: payload.title,
              recurrenceRule: mutation.payload.recurrenceRule || null,
              ...(mutation.timezone
                ? {
                    startAt:
                      parseZonedLocalDateTime(
                        mutation.payload.startAt,
                        mutation.timezone,
                      )?.toISOString() ?? null,
                    dueAt:
                      parseZonedLocalDateTime(
                        mutation.payload.dueAt,
                        mutation.timezone,
                      )?.toISOString() ?? null,
                  }
                : {}),
              description: mutation.payload.description,
              projectId: mutation.payload.projectId || null,
              gateName:
                mutation.payload.projectId === task.projectId
                  ? task.gateName
                  : null,
            }
          : {}),
        ...(taskType !== undefined ? { taskType, typeManual: true } : {}),
        ...(payload.customType !== undefined
          ? { customType: payload.customType, typeManual: true }
          : {}),
      })
    }
  }
  return [...byId.values()]
}
