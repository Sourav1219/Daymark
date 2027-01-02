"use client"

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { LockOpen, ShieldCheck, Trash2, X } from "lucide-react"

import styles from "./offline-storage-notice.module.css"

export type OfflineStorageNoticeMode = "cleared" | "enabled" | "unlocked"

const PENDING_NOTICE_KEY = "traketo:offline-storage-notice"
const NOTICE_DURATION_MS = 3_200

const copyByMode = {
  cleared: {
    ariaLabel: "Offline storage cleared",
    badge: "Cleared",
    Icon: Trash2,
  },
  enabled: {
    ariaLabel: "Offline storage enabled",
    badge: "On",
    Icon: ShieldCheck,
  },
  unlocked: {
    ariaLabel: "Offline storage unlocked",
    badge: "Unlocked",
    Icon: LockOpen,
  },
} as const

function isNoticeMode(value: string | null): value is OfflineStorageNoticeMode {
  return value === "enabled" || value === "unlocked" || value === "cleared"
}

export function storePendingOfflineNotice(mode: OfflineStorageNoticeMode) {
  try {
    window.sessionStorage.setItem(PENDING_NOTICE_KEY, mode)
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}

export function consumePendingOfflineNotice(): OfflineStorageNoticeMode | null {
  try {
    const value = window.sessionStorage.getItem(PENDING_NOTICE_KEY)
    if (!isNoticeMode(value)) return null
    window.sessionStorage.removeItem(PENDING_NOTICE_KEY)
    return value
  } catch {
    return null
  }
}

export function OfflineStorageNotice({
  mode,
  onDismiss,
}: Readonly<{
  mode: OfflineStorageNoticeMode
  onDismiss: () => void
}>) {
  const { ariaLabel, badge, Icon } = copyByMode[mode]

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, NOTICE_DURATION_MS)
    return () => window.clearTimeout(timer)
  }, [onDismiss])

  const portalTarget =
    typeof document !== "undefined"
      ? (document.getElementById("app-device-viewport") ?? document.body)
      : null
  if (!portalTarget) return null

  return createPortal(
    <div
      className={styles.notice}
      data-mode={mode}
      data-offline-storage-notice=""
      style={{ ["--os-notice-ms" as string]: `${NOTICE_DURATION_MS}ms` }}
    >
      <div
        aria-label={ariaLabel}
        aria-live="polite"
        className={styles.content}
        role="status"
      >
        <span aria-hidden="true" className={styles.icon}>
          <Icon />
        </span>
        <span aria-hidden="true" className={styles.text}>
          <b>Offline storage</b>
        </span>
        <strong aria-hidden="true" className={styles.badge}>
          {badge}
        </strong>
      </div>
      <button
        type="button"
        className={styles.dismiss}
        aria-label="Dismiss"
        onClick={onDismiss}
      >
        <X aria-hidden="true" />
      </button>
      <span aria-hidden="true" className={styles.progress} />
    </div>,
    portalTarget,
  )
}
