"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import {
  resolveClassification,
  formatTaskTypeLabel,
} from "@/features/quests/domain/classification"
import {
  CloudOff,
  Globe,
  LockKeyhole,
  RotateCw,
  Trash2,
  WifiOff,
} from "lucide-react"

import { CompanionFigure } from "@/features/authentication/ui/welcome/companion-figure"
import { ConfirmationDialog } from "@/components/system/confirmation-dialog"
import styles from "./offline-quest-shell.module.css"
import { BrandLockup } from "@/components/brand/traketo-brand"
import { ScrollableMain } from "@/components/shell/scrollable-main"
import { Input } from "@/components/ui/input"
import {
  clearPrivateOfflineData,
  OfflineStorageLockedError,
  getOfflineStorageStatus,
  readOfflineFullState,
  unlockPrivateOfflineData,
} from "@/features/offline/storage/offline-database"

type OfflineFullStateResult = Awaited<ReturnType<typeof readOfflineFullState>>

export function OfflineQuestShell() {
  const [state, setState] = useState<OfflineFullStateResult>(null)
  const [loaded, setLoaded] = useState(false)
  const [locked, setLocked] = useState(false)
  const [passcode, setPasscode] = useState("")
  const [enabled, setEnabled] = useState(false)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [readFailed, setReadFailed] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const reconnectRequest = useRef<AbortController | null>(null)
  useEffect(() => {
    void getOfflineStorageStatus()
      .then(async (status) => {
        setEnabled(status.enabled)
        setState(await readOfflineFullState())
      })
      .catch((error) => {
        if (error instanceof OfflineStorageLockedError) setLocked(true)
        else setReadFailed(true)
      })
      .finally(() => setLoaded(true))
  }, [])

  const reconnect = useCallback(async () => {
    reconnectRequest.current?.abort()
    setChecking(true)
    setMessage(null)
    const controller = new AbortController()
    reconnectRequest.current = controller
    const timeout = window.setTimeout(() => controller.abort(), 5_000)
    try {
      const response = await fetch("/api/health", {
        cache: "no-store",
        signal: controller.signal,
      })
      if (!response.ok) throw new Error("Traketo is unavailable")
      // A worker fallback keeps the original URL. A direct visit to the
      // offline page should instead open Home.
      if (window.location.pathname === "/~offline")
        window.location.replace("/today")
      else window.location.reload()
    } catch {
      if (reconnectRequest.current === controller)
        setMessage(
          "Traketo is still unreachable. Try again when you’re online.",
        )
    } finally {
      window.clearTimeout(timeout)
      if (reconnectRequest.current === controller) setChecking(false)
    }
  }, [])

  useEffect(() => {
    window.addEventListener("online", reconnect)
    return () => {
      window.removeEventListener("online", reconnect)
      reconnectRequest.current?.abort()
      reconnectRequest.current = null
    }
  }, [reconnect])

  async function unlock() {
    setBusy(true)
    try {
      if (!(await unlockPrivateOfflineData(passcode))) {
        setMessage("The offline passcode is incorrect.")
        return
      }
      setState(await readOfflineFullState())
      setLocked(false)
      setPasscode("")
      setMessage(null)
    } catch {
      setMessage("Couldn’t open your saved tasks. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  async function clear() {
    setBusy(true)
    try {
      await clearPrivateOfflineData()
      setState(null)
      setEnabled(false)
      setReadFailed(false)
      setLocked(false)
      setPasscode("")
      setMessage("Offline data was cleared from this device.")
    } catch {
      setMessage("Couldn’t clear offline data. Please try again.")
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="app-stage">
      <div className={`device-frame ${styles.frame}`}>
        <header className={styles.header}>
          <BrandLockup size={32} />
          {(state || locked || readFailed) && (
            <span>
              <CloudOff size={16} aria-hidden="true" /> Offline
            </span>
          )}
        </header>
        <ScrollableMain id="main-content" className={styles.main}>
          <h1 className="sr-only">Offline Workspace</h1>
          {!loaded ? (
            <p role="status">Opening saved tasks…</p>
          ) : !state ? (
            <div className={styles.center}>
              <div className={styles.scene} aria-hidden="true">
                <div className={styles.fox}>
                  <CompanionFigure />
                </div>
                <span>{locked ? <LockKeyhole /> : <WifiOff />}</span>
              </div>
              {locked ? (
                <form
                  onSubmit={(event) => {
                    event.preventDefault()
                    void unlock()
                  }}
                >
                  <h2>Unlock your tasks</h2>
                  <p>
                    Enter your offline passcode to see tasks saved on this
                    device.
                  </p>
                  <Input
                    aria-label="Offline passcode"
                    placeholder="Offline passcode"
                    autoComplete="off"
                    onChange={(event) => setPasscode(event.target.value)}
                    type="password"
                    value={passcode}
                    required
                  />
                  <button
                    className={styles.primary}
                    disabled={!passcode || busy}
                    type="submit"
                  >
                    <LockKeyhole size={18} aria-hidden="true" /> Unlock offline
                    data
                  </button>
                </form>
              ) : (
                <>
                  <h2>
                    {readFailed ? "Can’t load saved tasks" : "You’re offline"}
                  </h2>
                  <p>
                    {readFailed
                      ? "Reconnect to open your workspace."
                      : "No tasks are saved on this device yet. Reconnect to see your tasks."}
                  </p>
                </>
              )}
            </div>
          ) : (
            <section
              aria-labelledby="offline-tasks-heading"
              className={styles.saved}
            >
              <h2 id="offline-tasks-heading">Offline Tasks</h2>
              <div className={styles.profile}>
                <strong>
                  {state.profile?.userName ?? state.scope.userName}
                </strong>
                <div>
                  {state.profile?.workspaceName ?? state.scope.workspaceName}
                </div>
                {state.profile?.timezone && (
                  <div>
                    <Globe size={14} aria-hidden="true" />{" "}
                    {state.profile.timezone}
                  </div>
                )}
                {state.updatedAt && (
                  <div>
                    Saved {new Date(state.updatedAt).toLocaleDateString()}
                  </div>
                )}
              </div>
              {state.pendingCount > 0 && (
                <p>
                  {state.pendingCount}{" "}
                  {state.pendingCount === 1 ? "change" : "changes"} waiting to
                  sync when you reconnect.
                </p>
              )}
              {state.conflicts.length > 0 && (
                <p role="alert">
                  {state.conflicts.length}{" "}
                  {state.conflicts.length === 1
                    ? "change needs"
                    : "changes need"}{" "}
                  review when you reconnect.
                </p>
              )}
              {!state.quests.length && (
                <p>No active tasks in your saved copy.</p>
              )}
              {state.quests.map((quest) => (
                <article key={quest.id}>
                  <h3>{quest.title}</h3>
                  <p>
                    {formatTaskTypeLabel(resolveClassification(quest))} ·{" "}
                    {quest.priority} priority
                    {quest.gateName && ` · ${quest.gateName}`}
                  </p>
                  {(state.queuedCreationIds.has(quest.id) ||
                    quest.id.startsWith("offline-")) && (
                    <small>Waiting to sync</small>
                  )}
                </article>
              ))}
            </section>
          )}
          <div className={styles.actions}>
            {message && <p role={locked ? "alert" : "status"}>{message}</p>}
            <button
              className={locked ? styles.secondary : styles.primary}
              onClick={reconnect}
              disabled={checking || busy}
              aria-busy={checking}
              type="button"
            >
              <RotateCw size={19} aria-hidden="true" />{" "}
              {checking ? "Reconnecting…" : "Try reconnecting"}
            </button>
            {loaded && enabled && (
              <ConfirmationDialog
                triggerLabel="Clear offline data"
                trigger={
                  <button
                    type="button"
                    disabled={busy || checking}
                    className={styles.clear}
                  >
                    <Trash2 size={16} aria-hidden="true" /> Clear offline data
                  </button>
                }
                title="Clear offline data?"
                description="This removes the saved copy on this device. Any changes that haven’t synced will be lost."
                confirmLabel="Clear offline data"
                variant="destructive"
                onConfirm={clear}
              />
            )}
          </div>
        </ScrollableMain>
      </div>
    </div>
  )
}
