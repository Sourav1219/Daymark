"use client"

import type { ReactNode } from "react"
import { postOfflineMutation } from "@/features/offline/client/post-offline-mutation"
import {
  mutationQuestId,
  replayableOfflineMutations,
  withExpectedVersion,
} from "@/features/offline/domain/replay-queue"
import { suggestClassification } from "@/features/quests/domain/classification"
import type { ClassifyQuestCommand } from "@/features/quests/validation/classification-validation"
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react"
import { usePathname, useRouter } from "next/navigation"
import { Dialog } from "radix-ui"
import {
  CloudOff,
  LockKeyhole,
  RefreshCw,
  TriangleAlert,
  X,
} from "lucide-react"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import { Badge } from "@/components/ui/badge"
import { Input } from "@/components/ui/input"
import { logger } from "@/lib/observability/logger"
import type { GateView } from "@/features/gates/domain/types"
import type { LabelView } from "@/features/labels/domain/types"
import type { QuestView } from "@/features/quests/domain/types"
import type {
  OfflineCreatePayload,
  OfflineMutation,
  OfflineScope,
  UserProfileSnapshot,
} from "@/features/offline/domain/types"
import {
  cacheOfflineGates,
  cacheOfflineLabels,
  cacheOfflineProfile,
  cacheOfflineQuests,
  protectOfflineChanges,
  listOfflineMutations,
  markOfflineMutationConflict,
  offlineStorageChangedEvent,
  queueOfflineMutation,
  removeOfflineMutation,
  advancePendingOfflineMutationVersion,
  retryOfflineMutationWithVersion,
  setActiveOfflineScope,
  getOfflineStorageStatus,
  unlockPrivateOfflineData,
} from "@/features/offline/storage/offline-database"

type OfflineContextValue = Readonly<{
  conflicts: readonly OfflineMutation[]
  isOffline: boolean
  pendingCount: number
  offlineDeletedIds: ReadonlySet<string>
  offlineCompletedIds: ReadonlySet<string>
  queueCompletion: (quest: QuestView) => Promise<void>
  queueClassification: (
    input: ClassifyQuestCommand & { title: string },
  ) => Promise<void>
  queueCreate: (formData: FormData) => Promise<QuestView>
  pendingEdits: readonly OfflineMutation[]
  queueEdit: (
    quest: QuestView,
    formData: FormData,
    timezone?: string,
  ) => Promise<void>
  queueTransition: (
    quest: QuestView,
    type: "delete" | "reopen",
  ) => Promise<void>
  refreshQueue: () => Promise<void>
  syncBeforeLogout: () => Promise<void>
  resumeAfterLogoutFailure: () => void
  scope: OfflineScope
  snapshotGates: (gates: readonly GateView[]) => Promise<void>
  snapshotLabels: (labels: readonly LabelView[]) => Promise<void>
  snapshotProfile: (profile: UserProfileSnapshot) => Promise<void>
  snapshotQuests: (quests: readonly QuestView[], day?: string) => Promise<void>
}>

const OfflineContext = createContext<OfflineContextValue | null>(null)

function subscribeConnectivity(callback: () => void) {
  window.addEventListener("online", callback)
  window.addEventListener("offline", callback)
  return () => {
    window.removeEventListener("online", callback)
    window.removeEventListener("offline", callback)
  }
}

function onlineSnapshot() {
  return navigator.onLine
}

function serverOnlineSnapshot() {
  return true
}

function createPayload(formData: FormData): OfflineCreatePayload {
  const value = (name: string) => String(formData.get(name) ?? "")
  return {
    customType: value("customType") || undefined,
    description: value("description"),
    dueAt: value("dueAt"),
    parentTaskId: value("parentTaskId"),
    priority: value("priority") || "medium",
    projectId: value("projectId"),
    recurrenceRule: value("recurrenceRule"),
    startAt: value("startAt"),
    taskType: value("taskType") || undefined,
    title: value("title").trim(),
  }
}

function optimisticQuest(id: string, payload: OfflineCreatePayload): QuestView {
  const suggested = suggestClassification(payload.title, payload.description)
  return {
    ...suggested,
    ...(payload.taskType
      ? {
          taskType: payload.taskType as QuestView["taskType"],
          typeManual: true,
        }
      : {}),
    ...(payload.customType
      ? { customType: payload.customType, typeManual: true }
      : {}),
    completedAt: null,
    deletedAt: null,
    description: payload.description.trim(),
    dueAt: null,
    gateName: null,
    id,
    labels: [],
    parentTaskId: payload.parentTaskId || null,
    position: Number.MAX_SAFE_INTEGER,
    priority: payload.priority as QuestView["priority"],
    projectId: payload.projectId || null,
    recurrenceOccurrenceAt: null,
    recurrenceRule: payload.recurrenceRule.trim().toUpperCase() || null,
    recurrenceSequence: null,
    recurrenceSeriesId: null,
    recurrenceTimezone: null,
    startAt: null,
    status: "open",
    subquestCount: 0,
    title: payload.title,
    version: 1,
  }
}

/**
 * Fire-and-forget offline work must still report failures. An unhandled
 * rejection here silently leaves the queue stale with no UI indication.
 */
function logOfflineFailure(message: string) {
  return (error: unknown) => {
    logger.error(message, error instanceof Error ? error : undefined)
  }
}

export function OfflineProvider({
  children,
  scope,
  userProfile,
}: Readonly<{
  children: ReactNode
  scope: OfflineScope
  userProfile?: UserProfileSnapshot
}>) {
  const router = useRouter()
  const online = useSyncExternalStore(
    subscribeConnectivity,
    onlineSnapshot,
    serverOnlineSnapshot,
  )

  const [mutations, setMutations] = useState<readonly OfflineMutation[]>([])
  const inFlight = useRef<Promise<void> | null>(null)
  const signingOut = useRef(false)
  const replayAttempts = useRef(0)
  const replayTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  const refreshQueue = useCallback(async () => {
    setMutations(await listOfflineMutations(scope.key))
  }, [scope.key])

  // Replay stays in the unlocked client. The service worker never gets the key.
  const replay = useCallback(
    function startReplay() {
      if (inFlight.current) return inFlight.current
      async function replayPendingMutations() {
        if (
          !navigator.onLine ||
          signingOut.current ||
          replayTimer.current ||
          replayAttempts.current > 5
        )
          return

        let applied = 0
        let retryTransientFailure = false
        let rateLimitDelay: number | undefined
        const latestVersions = new Map<
          string,
          { id: string; version: number }
        >()
        const blocked = new Set<string>()

        try {
          const pending = replayableOfflineMutations(
            await listOfflineMutations(scope.key),
          )

          for (const [index, mutation] of pending.entries()) {
            if (signingOut.current) break
            const questId = mutationQuestId(mutation)
            if (blocked.has(questId)) continue
            try {
              const replayMutation = withExpectedVersion(
                mutation,
                latestVersions.get(questId),
              )
              const result = await postOfflineMutation(replayMutation)
              if (result.status === "rate-limited") {
                rateLimitDelay = result.retryAfterMs
                break
              } else if (result.status === "applied") {
                const prior = { id: mutation.id, version: result.quest.version }
                latestVersions.set(result.quest.id, prior)
                // Persist the authoritative version into every queued follow-up
                // before replaying it. If the browser closes between mutations,
                // the next replay still resumes with the correct version.
                await Promise.all(
                  pending
                    .slice(index + 1)
                    .filter(
                      (candidate) =>
                        candidate.type !== "create" &&
                        candidate.payload.questId === result.quest.id,
                    )
                    .map((candidate) =>
                      advancePendingOfflineMutationVersion(candidate.id, prior),
                    ),
                )
                await removeOfflineMutation(mutation.id)
                applied += 1
              } else if (result.status === "conflict") {
                await markOfflineMutationConflict(mutation.id, result.conflict)
                blocked.add(questId)
              } else {
                await markOfflineMutationConflict(mutation.id, {
                  message: result.message,
                  serverQuest: null,
                })
                blocked.add(questId)
              }
            } catch (error) {
              const reason =
                error instanceof Error ? error.message : "SYNC_FAILED"

              if (reason === "AUTHORIZATION_REQUIRED") {
                await protectOfflineChanges()
                toast.error(
                  "Your session ended. Sign in again to sync your changes.",
                )
              } else if (reason === "SYNC_REJECTED_PERMANENTLY") {
                // The server refused this change for good. Retrying cannot
                // succeed, so surface it as a conflict the user can resolve
                // instead of burning the backoff budget on it.
                await markOfflineMutationConflict(mutation.id, {
                  message:
                    "This change was rejected by the server and will not be retried.",
                  serverQuest: null,
                })
                blocked.add(questId)
                continue
              } else {
                retryTransientFailure = navigator.onLine
              }
              break
            }
          }
        } finally {
          if (applied > 0) {
            replayAttempts.current = 0
            toast.success(
              `${applied} offline change${applied === 1 ? "" : "s"} synchronized`,
            )
            router.refresh()
          }
          let retryDelay = rateLimitDelay
          if (retryTransientFailure) {
            const attempt = replayAttempts.current++
            if (attempt < 5) retryDelay = 500 * 2 ** attempt
          }
          if (
            !signingOut.current &&
            navigator.onLine &&
            retryDelay !== undefined
          ) {
            replayTimer.current = setTimeout(() => {
              replayTimer.current = null
              void startReplay().catch(
                logOfflineFailure("Offline replay failed"),
              )
            }, retryDelay)
          }
          if (!signingOut.current) await refreshQueue()
        }
      }
      const active = replayPendingMutations().finally(() => {
        inFlight.current = null
      })
      inFlight.current = active
      return active
    },
    [refreshQueue, router, scope.key],
  )

  const syncBeforeLogout = useCallback(async () => {
    // Reuse a running replay. A network stall must not trap someone in a session.
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      if (replayTimer.current) {
        clearTimeout(replayTimer.current)
        replayTimer.current = null
      }
      replayAttempts.current = 0
      if (navigator.onLine)
        await Promise.race([
          replay(),
          new Promise<void>((resolve) => {
            timer = setTimeout(resolve, 5000)
          }),
        ])
    } finally {
      if (timer) clearTimeout(timer)
      signingOut.current = true
      if (replayTimer.current) clearTimeout(replayTimer.current)
    }
  }, [replay])

  useEffect(() => {
    function synchronizeStorage() {
      if (signingOut.current) return
      void setActiveOfflineScope(scope)
        .then(() =>
          Promise.all([
            refreshQueue(),
            userProfile ? cacheOfflineProfile(scope, userProfile) : undefined,
          ]),
        )
        .catch(logOfflineFailure("Offline scope could not be activated"))
    }
    synchronizeStorage()
    window.addEventListener(offlineStorageChangedEvent, synchronizeStorage)
    return () =>
      window.removeEventListener(offlineStorageChangedEvent, synchronizeStorage)
  }, [refreshQueue, scope, userProfile])

  useEffect(() => {
    if (online) {
      void replay().catch(logOfflineFailure("Offline replay failed"))
    } else {
      replayAttempts.current = 0
      if (replayTimer.current) clearTimeout(replayTimer.current)
      replayTimer.current = null
    }
  }, [online, replay])

  // Replay pending mutations that become visible after an unlock while
  // already online. The main online-effect above only fires when `online`
  // toggles, but mutations can appear later when the encryption key is
  // provided. Concurrent callers share the same replay promise.
  useEffect(() => {
    if (!online) return
    if (replayableOfflineMutations(mutations).length > 0) {
      void replay().catch(logOfflineFailure("Offline replay failed"))
    }
  }, [mutations, online, replay])

  useEffect(
    () => () => {
      if (replayTimer.current) clearTimeout(replayTimer.current)
    },
    [],
  )

  useEffect(() => {
    function synchronized(event: MessageEvent) {
      if (
        event.data !== "TRAKETO_OFFLINE_SYNCED" &&
        event.data !== "DAYMARK_OFFLINE_SYNCED"
      )
        return
      void refreshQueue().catch(
        logOfflineFailure("Offline queue could not be refreshed"),
      )
      router.refresh()
    }
    navigator.serviceWorker?.addEventListener("message", synchronized)
    return () =>
      navigator.serviceWorker?.removeEventListener("message", synchronized)
  }, [refreshQueue, router])

  const value = useMemo<OfflineContextValue>(
    () => ({
      offlineDeletedIds: new Set(
        mutations.flatMap((mutation) =>
          mutation.type === "delete" && mutation.status === "pending"
            ? [mutation.payload.questId]
            : [],
        ),
      ),
      offlineCompletedIds: new Set(
        mutations.flatMap((mutation) =>
          mutation.type === "complete" && mutation.status === "pending"
            ? [mutation.payload.questId]
            : [],
        ),
      ),
      conflicts: mutations.filter(({ status }) => status === "conflict"),
      isOffline: !online,
      pendingCount: mutations.filter(({ status }) => status === "pending")
        .length,
      queueCompletion: async (quest) => {
        await queueOfflineMutation({
          conflict: null,
          createdAt: new Date().toISOString(),
          id: crypto.randomUUID(),
          payload: {
            expectedVersion: quest.version,
            questId: quest.id,
            title: quest.title,
          },
          scopeKey: scope.key,
          status: "pending",
          type: "complete",
          workspaceId: scope.workspaceId,
        })
        await refreshQueue()
      },
      queueCreate: async (formData) => {
        const id = crypto.randomUUID()
        const payload = createPayload(formData)
        const quest = optimisticQuest(id, payload)
        await queueOfflineMutation({
          conflict: null,
          createdAt: new Date().toISOString(),
          id,
          optimisticQuest: quest,
          payload,
          scopeKey: scope.key,
          status: "pending",
          type: "create",
          workspaceId: scope.workspaceId,
        })
        await refreshQueue()
        return quest
      },
      pendingEdits: replayableOfflineMutations(mutations).filter(
        (mutation) => mutation.type === "edit",
      ),
      queueEdit: async (quest, formData, timezone) => {
        await queueOfflineMutation({
          conflict: null,
          createdAt: new Date().toISOString(),
          id: crypto.randomUUID(),
          payload: {
            ...createPayload(formData),
            expectedVersion: quest.version,
            questId: quest.id,
          },
          scopeKey: scope.key,
          status: "pending",
          type: "edit",
          timezone,
          workspaceId: scope.workspaceId,
        })
        await refreshQueue()
      },
      queueTransition: async (quest, type) => {
        await queueOfflineMutation({
          conflict: null,
          createdAt: new Date().toISOString(),
          id: crypto.randomUUID(),
          payload: {
            expectedVersion: quest.version,
            questId: quest.id,
            title: quest.title,
          },
          scopeKey: scope.key,
          status: "pending",
          type,
          workspaceId: scope.workspaceId,
        })
        await refreshQueue()
      },
      refreshQueue,
      syncBeforeLogout,
      resumeAfterLogoutFailure: () => {
        signingOut.current = false
        replayTimer.current = null
        void refreshQueue().catch(
          logOfflineFailure("Offline queue refresh failed"),
        )
      },
      queueClassification: async (payload) => {
        await queueOfflineMutation({
          conflict: null,
          createdAt: new Date().toISOString(),
          id: crypto.randomUUID(),
          payload,
          scopeKey: scope.key,
          status: "pending",
          type: "classify",
          workspaceId: scope.workspaceId,
        })
        await refreshQueue()
      },
      scope,
      snapshotGates: (gates) => cacheOfflineGates(scope, gates),
      snapshotLabels: (labels) => cacheOfflineLabels(scope, labels),
      snapshotProfile: (profile) => cacheOfflineProfile(scope, profile),
      snapshotQuests: (quests, day) =>
        cacheOfflineQuests(scope, quests, undefined, day),
    }),
    [mutations, online, refreshQueue, scope, syncBeforeLogout],
  )

  return (
    <OfflineContext.Provider value={value}>
      {children}
      <ConflictDialog conflicts={value.conflicts} replay={replay} />
    </OfflineContext.Provider>
  )
}

export function useOffline() {
  const value = useContext(OfflineContext)
  if (!value) throw new Error("useOffline must be used inside OfflineProvider")
  return value
}

export function useOptionalOffline() {
  return useContext(OfflineContext)
}

export function OfflineStatusBar() {
  const { conflicts, isOffline, pendingCount, scope } = useOffline()
  const pathname = usePathname()
  const [locked, setLocked] = useState(false)
  const [passcode, setPasscode] = useState("")
  const [unlocking, setUnlocking] = useState(false)
  const [unlockError, setUnlockError] = useState<string | null>(null)

  useEffect(() => {
    function updateLockStatus() {
      void getOfflineStorageStatus()
        .then((status) => setLocked(status.locked))
        .catch(logOfflineFailure("Offline lock status could not be read"))
    }
    updateLockStatus()
    window.addEventListener(offlineStorageChangedEvent, updateLockStatus)
    return () =>
      window.removeEventListener(offlineStorageChangedEvent, updateLockStatus)
  }, [])

  async function unlock() {
    setUnlocking(true)
    setUnlockError(null)
    try {
      if (!(await unlockPrivateOfflineData(passcode, scope.key))) {
        setUnlockError("The offline passcode is incorrect.")
        return
      }
      setLocked(false)
      setPasscode("")
      toast.success("Offline data unlocked")
    } catch (error) {
      logOfflineFailure("Offline data could not be unlocked")(error)
      setUnlockError("Offline data could not be unlocked. Try again.")
    } finally {
      setUnlocking(false)
    }
  }

  if (locked && pathname === "/profile/data") return null
  if (locked) {
    return (
      <div
        aria-live="polite"
        className="flex flex-wrap items-center justify-center gap-2 border-b border-warning/30 bg-warning/10 px-4 py-2 text-center text-xs text-warning"
        role="status"
      >
        <LockKeyhole aria-hidden="true" className="size-4" />
        <span>Offline data is locked for this browser session.</span>
        <Input
          aria-label="Offline data passcode"
          autoComplete="off"
          className="h-8 w-48 bg-surface"
          disabled={unlocking}
          onChange={(event) => setPasscode(event.target.value)}
          type="password"
          value={passcode}
        />
        <Button
          disabled={unlocking || passcode.length === 0}
          onClick={unlock}
          size="sm"
          type="button"
          variant="outline"
        >
          {unlocking ? "Unlocking" : "Unlock offline data"}
        </Button>
        {unlockError ? <span role="alert">{unlockError}</span> : null}
      </div>
    )
  }

  if (!isOffline && pendingCount === 0 && conflicts.length === 0) return null

  return (
    <div
      aria-live="polite"
      className="flex flex-wrap items-center justify-center gap-2 border-b border-warning/30 bg-warning/10 px-4 py-2 text-center text-xs text-warning"
      role="status"
    >
      {isOffline ? <CloudOff aria-hidden="true" className="size-4" /> : null}
      <span>
        {isOffline
          ? "Offline — recent tasks remain available on this device."
          : "Online"}
        {pendingCount > 0
          ? ` · ${pendingCount} change${pendingCount === 1 ? "" : "s"} queued`
          : ""}
        {conflicts.length > 0
          ? ` · ${conflicts.length} conflict${conflicts.length === 1 ? "" : "s"}`
          : ""}
      </span>
    </div>
  )
}

function ConflictDialog({
  conflicts,
  replay,
}: Readonly<{
  conflicts: readonly OfflineMutation[]
  replay: () => Promise<void>
}>) {
  const [open, setOpen] = useState(false)
  const { refreshQueue } = useOffline()

  if (conflicts.length === 0) return null

  return (
    <Dialog.Root onOpenChange={setOpen} open={open}>
      <Dialog.Trigger asChild>
        <Button className="fixed right-4 bottom-4 z-40" variant="destructive">
          <TriangleAlert aria-hidden="true" />
          Review offline conflicts
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-background/80 backdrop-blur-sm" />
        <Dialog.Content className="fixed top-1/2 left-1/2 z-50 grid max-h-[80vh] w-[calc(100%_-_2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-panel border border-border-strong bg-popover p-5 shadow-float outline-none">
          <div className="flex items-start justify-between gap-3">
            <div>
              <Dialog.Title className="text-lg font-semibold">
                Resolve offline conflicts
              </Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-ink-muted">
                Server versions are never overwritten silently. Keep the server
                state or explicitly apply your offline change to the latest
                version.
              </Dialog.Description>
            </div>
            <Dialog.Close asChild>
              <Button
                aria-label="Close conflict review"
                size="icon-sm"
                variant="ghost"
              >
                <X aria-hidden="true" />
              </Button>
            </Dialog.Close>
          </div>
          {conflicts.map((mutation) => (
            <section
              className="grid gap-3 rounded-control border border-border-soft bg-surface-inset p-4"
              key={mutation.id}
            >
              <div>
                <Badge variant="outline">{mutation.type}</Badge>
                <p className="mt-2 text-sm">{mutation.conflict?.message}</p>
                <p className="mt-2 rounded-control border border-border-soft bg-background/60 p-2 text-xs">
                  <strong>Your offline change:</strong>{" "}
                  {mutation.type === "create"
                    ? `Create “${mutation.payload.title}”`
                    : mutation.type === "edit"
                      ? `Update to “${mutation.payload.title}”`
                      : `${mutation.type} “${mutation.payload.title}”`}
                </p>
                {mutation.conflict?.serverQuest ? (
                  <p className="mt-1 text-xs text-ink-muted">
                    Server: {mutation.conflict.serverQuest.title} · v
                    {mutation.conflict.serverQuest.version} ·{" "}
                    {mutation.conflict.serverQuest.status}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={async () => {
                    await removeOfflineMutation(mutation.id)
                    await refreshQueue()
                  }}
                  variant="outline"
                >
                  Keep server state
                </Button>
                {mutation.type !== "create" &&
                mutation.conflict?.serverQuest ? (
                  <Button
                    onClick={async () => {
                      const version = mutation.conflict?.serverQuest?.version
                      if (!version) return
                      await retryOfflineMutationWithVersion(
                        mutation.id,
                        version,
                      )
                      await refreshQueue()
                      await replay()
                    }}
                  >
                    <RefreshCw aria-hidden="true" />
                    Apply my change to latest
                  </Button>
                ) : null}
              </div>
            </section>
          ))}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
