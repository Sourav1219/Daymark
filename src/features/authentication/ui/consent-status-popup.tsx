"use client"

import { useEffect } from "react"
import { createPortal } from "react-dom"
import {
  BellOff,
  BellRing,
  HardDrive,
  MailCheck,
  MailMinus,
  X,
} from "lucide-react"

import styles from "./consent-status-popup.module.css"

export type ConsentStatusKind = "email" | "offline" | "push"

const popupCopy = {
  email: "Email reminders",
  offline: "Device storage",
  push: "Web push",
} as const

const noticeDurationMs = 3_000

export function ConsentStatusPopup({
  enabled,
  kind,
  onDismiss,
}: Readonly<{
  enabled: boolean
  kind: ConsentStatusKind
  onDismiss: () => void
}>) {
  const ItemIcon =
    kind === "email"
      ? enabled
        ? MailCheck
        : MailMinus
      : kind === "push"
        ? enabled
          ? BellRing
          : BellOff
        : HardDrive
  const label = popupCopy[kind]
  const ariaStatus = enabled ? "Enabled" : "Withdrawn"
  const badge = enabled ? "On" : "Off"

  useEffect(() => {
    const timeout = window.setTimeout(onDismiss, noticeDurationMs)
    return () => window.clearTimeout(timeout)
  }, [onDismiss])

  const portalTarget =
    typeof document !== "undefined"
      ? (document.getElementById("app-device-viewport") ?? document.body)
      : null
  if (!portalTarget) return null

  return createPortal(
    <div
      className={styles.notice}
      data-consent-notice=""
      data-kind={kind}
      data-status={enabled ? "enabled" : "withdrawn"}
      style={{ ["--cs-notice-ms" as string]: `${noticeDurationMs}ms` }}
    >
      <div
        aria-label={`${label} ${ariaStatus}`}
        aria-live="polite"
        className={styles.content}
        role="status"
      >
        <span aria-hidden="true" className={styles.icon}>
          <ItemIcon />
        </span>
        <span aria-hidden="true" className={styles.text}>
          <b>{label}</b>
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
