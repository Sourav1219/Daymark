"use client"

import {
  type FormEvent,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react"
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  LockKeyhole,
  ShieldCheck,
  Trash2,
} from "lucide-react"

import styles from "./offline-storage-control.module.css"
import {
  consumePendingOfflineNotice,
  OfflineStorageNotice,
  type OfflineStorageNoticeMode,
  storePendingOfflineNotice,
} from "./offline-storage-notice"
import { useOptionalOffline } from "./offline-provider"
import {
  clearPrivateOfflineData,
  enablePrivateOfflineData,
  getOfflineStorageStatus,
  offlineStorageChangedEvent,
  offlinePasscodeMinLength,
  unlockPrivateOfflineData,
} from "@/features/offline/storage/offline-database"

type FeedbackState = {
  text: string
  tone: "error" | "success"
}

export function OfflineStorageControl({
  onCleared,
  onNotice,
}: {
  onCleared?: (() => void) | undefined
  onNotice?: ((mode: OfflineStorageNoticeMode) => void) | undefined
}) {
  const inputId = useId()
  const noticeSeq = useRef(0)
  const offline = useOptionalOffline()
  const [status, setStatus] = useState({ enabled: false, locked: false })
  const [passcode, setPasscode] = useState("")
  const [showPasscode, setShowPasscode] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackState | null>(null)
  const [localNotice, setLocalNotice] = useState<{
    id: number
    mode: OfflineStorageNoticeMode
  } | null>(null)
  const [pending, setPending] = useState(false)

  const emitNotice = useCallback(
    (mode: OfflineStorageNoticeMode) => {
      if (onNotice) {
        onNotice(mode)
        return
      }
      noticeSeq.current += 1
      setLocalNotice({ id: noticeSeq.current, mode })
    },
    [onNotice],
  )

  const dismissLocalNotice = useCallback(() => setLocalNotice(null), [])

  useEffect(() => {
    const refresh = () => void getOfflineStorageStatus().then(setStatus)
    refresh()
    window.addEventListener(offlineStorageChangedEvent, refresh)
    return () => window.removeEventListener(offlineStorageChangedEvent, refresh)
  }, [])

  useEffect(() => {
    if (onNotice) return
    const timer = window.setTimeout(() => {
      const mode = consumePendingOfflineNotice()
      if (mode) emitNotice(mode)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [emitNotice, onNotice])

  // The stricter minimum applies only when creating a passcode. Unlocking
  // accepts any non-empty value so passcodes chosen before the minimum was
  // raised stay usable instead of locking their owner out.
  const minimumLength = status.enabled ? 1 : offlinePasscodeMinLength
  const meetsMinimum = passcode.length >= minimumLength

  async function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (pending || !meetsMinimum) return
    const wasEnabled = status.enabled
    setPending(true)
    setFeedback(null)
    try {
      if (wasEnabled) {
        if (!(await unlockPrivateOfflineData(passcode, offline?.scope.key))) {
          setFeedback({
            text: "The offline passcode is incorrect.",
            tone: "error",
          })
          return
        }
      } else {
        await enablePrivateOfflineData(passcode, offline?.scope.key)
      }
      setPasscode("")
      setShowPasscode(false)
      setStatus(await getOfflineStorageStatus())
      setFeedback({
        text: wasEnabled
          ? "Offline data is unlocked for this browser session."
          : "Encrypted offline storage is enabled. Unlock it after this page reloads.",
        tone: "success",
      })
      if (wasEnabled) {
        emitNotice("unlocked")
      } else {
        storePendingOfflineNotice("enabled")
        window.location.reload()
      }
    } catch (error) {
      setFeedback({
        text:
          error instanceof Error ? error.message : "Offline storage failed.",
        tone: "error",
      })
    } finally {
      setPending(false)
    }
  }

  async function clear() {
    setPending(true)
    setFeedback(null)
    try {
      await clearPrivateOfflineData()
      setStatus({ enabled: false, locked: false })
      setPasscode("")
      setShowPasscode(false)
      setFeedback({
        text: "All offline task data was cleared from this device.",
        tone: "success",
      })
      emitNotice("cleared")
      onCleared?.()
    } catch {
      setFeedback({
        text: "Offline data could not be cleared. Please try again.",
        tone: "error",
      })
    } finally {
      setPending(false)
    }
  }

  return (
    <div className={styles.root}>
      <div className={styles.infoCard}>
        <span aria-hidden="true" className={styles.infoIcon}>
          <ShieldCheck />
        </span>
        <div className={styles.infoText}>
          <span className={styles.infoTitle}>
            {status.enabled
              ? "Encrypted on this device"
              : "Optional & encrypted"}
          </span>
          <p className={styles.infoDesc}>
            Snapshots expire after 7 days. Queued changes stay until synced or
            cleared.
          </p>
        </div>
      </div>

      <form className={styles.form} onSubmit={submit}>
        <div className={styles.field}>
          <div className={styles.fieldHead}>
            <label className={styles.label} htmlFor={inputId}>
              {status.enabled ? "Offline passcode" : "Create offline passcode"}
            </label>
            {!status.enabled ? (
              <span
                className={styles.countPill}
                data-ready={meetsMinimum ? "true" : "false"}
              >
                {meetsMinimum ? (
                  <>
                    <Check aria-hidden="true" /> Ready
                  </>
                ) : (
                  `${passcode.length}/${offlinePasscodeMinLength} min`
                )}
              </span>
            ) : null}
          </div>
          <div className={styles.inputWrap}>
            <input
              autoComplete="off"
              className={styles.input}
              disabled={pending}
              id={inputId}
              maxLength={128}
              minLength={minimumLength}
              onChange={(event) => setPasscode(event.target.value)}
              placeholder={
                status.enabled
                  ? "Enter passcode to unlock"
                  : `${offlinePasscodeMinLength}+ characters`
              }
              type={showPasscode ? "text" : "password"}
              value={passcode}
            />
            <button
              aria-label={showPasscode ? "Hide passcode" : "Show passcode"}
              className={styles.revealBtn}
              disabled={pending}
              onClick={() => setShowPasscode((value) => !value)}
              type="button"
            >
              {showPasscode ? (
                <EyeOff aria-hidden="true" />
              ) : (
                <Eye aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        <div className={styles.actions}>
          <button
            className={styles.primaryBtn}
            disabled={pending || !meetsMinimum}
            type="submit"
          >
            <LockKeyhole aria-hidden="true" />
            <span>
              {status.enabled
                ? "Unlock offline data"
                : "Enable encrypted offline data"}
            </span>
          </button>
          {status.enabled ? (
            <button
              className={styles.clearBtn}
              disabled={pending}
              onClick={clear}
              type="button"
            >
              <Trash2 aria-hidden="true" />
              <span>Clear offline data</span>
            </button>
          ) : null}
        </div>
      </form>

      {feedback ? (
        <p className={styles.status} data-tone={feedback.tone} role="status">
          {feedback.tone === "error" ? (
            <AlertCircle aria-hidden="true" />
          ) : (
            <CheckCircle2 aria-hidden="true" />
          )}
          <span>{feedback.text}</span>
        </p>
      ) : null}
      {localNotice ? (
        <OfflineStorageNotice
          key={localNotice.id}
          mode={localNotice.mode}
          onDismiss={dismissLocalNotice}
        />
      ) : null}
    </div>
  )
}
