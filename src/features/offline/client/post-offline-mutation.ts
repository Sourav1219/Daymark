import type {
  OfflineMutation,
  OfflineMutationResult,
} from "@/features/offline/domain/types"
import { logger } from "@/lib/observability/logger"

export async function postOfflineMutation(mutation: OfflineMutation) {
  const response = await fetch("/api/offline/mutations", {
    body: JSON.stringify({
      ...(mutation.type === "complete" || mutation.type === "create"
        ? { recordedAt: mutation.createdAt }
        : {}),
      id: mutation.id,
      payload: mutation.payload,
      type: mutation.type,
      workspaceId: mutation.workspaceId,
    }),
    cache: "no-store",
    credentials: "same-origin",
    headers: { "content-type": "application/json" },
    method: "POST",
  })

  if (response.status === 401) {
    throw new Error("AUTHORIZATION_REQUIRED")
  }

  if (response.status === 429) {
    const seconds = Number(response.headers.get("Retry-After"))
    const delay =
      Number.isFinite(seconds) && seconds > 0 ? seconds * 1_000 : 30_000
    return {
      status: "rate-limited" as const,
      retryAfterMs: Math.min(delay, 2_147_483_647),
    }
  }

  if (response.ok || response.status === 409 || response.status === 422) {
    const result = (await response
      .json()
      .catch(() => null)) as OfflineMutationResult | null
    if (result?.mutationId === mutation.id) {
      if (response.ok && result.status === "applied" && result.quest) {
        return result
      }
      if (
        response.status === 409 &&
        result.status === "conflict" &&
        result.conflict
      ) {
        return result
      }
      if (result.status === "rejected" && typeof result.message === "string") {
        return result
      }
    }
  }

  logger.warn("offline.replay_unexpected_response", { status: response.status })
  const permanent = response.status >= 400 && response.status < 500
  throw new Error(permanent ? "SYNC_REJECTED_PERMANENTLY" : "SYNC_FAILED")
}
