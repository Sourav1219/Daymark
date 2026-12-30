import type { OfflineMutation } from "@/features/offline/domain/types"

export function mutationQuestId(mutation: OfflineMutation) {
  return mutation.type === "create" ? mutation.id : mutation.payload.questId
}

// Persist the same predecessor when advancing an encrypted queued item
// and when replaying it immediately in this tab.
export function withExpectedVersion(
  mutation: OfflineMutation,
  prior?: { id: string; version: number },
): OfflineMutation {
  if (
    !prior ||
    mutation.type === "create" ||
    mutation.status !== "pending" ||
    mutation.payload.expectedVersion >= prior.version
  )
    return mutation
  return {
    ...mutation,
    payload: {
      ...mutation.payload,
      expectedVersion: prior.version,
      ...(mutation.type === "complete" ? { previousMutationId: prior.id } : {}),
    },
  } as OfflineMutation
}

export function replayableOfflineMutations(
  mutations: readonly OfflineMutation[],
) {
  const blocked = new Set<string>()
  return [...mutations]
    .sort((left, right) => {
      // A locally created task must exist before any edits can be sent.
      if (left.type === "create" && right.type !== "create") return -1
      if (right.type === "create" && left.type !== "create") return 1
      return (
        left.createdAt.localeCompare(right.createdAt) ||
        left.id.localeCompare(right.id)
      )
    })
    .filter((mutation) => {
      const questId = mutationQuestId(mutation)
      if (mutation.status === "conflict") blocked.add(questId)
      return !blocked.has(questId)
    })
}
