"use client"

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { MailCheck, UserRound, X } from "lucide-react"

import styles from "./profile-update-popup.module.css"

export type ProfileUpdateKind = "email" | "name"

const updateCopy = {
  email: {
    announcement: "Sign-in email updated and verified.",
    badge: "Verified",
    detail: "updated",
    title: "Email",
  },
  name: {
    announcement: "Profile name updated.",
    badge: "Saved",
    detail: "updated",
    title: "Name",
  },
} as const

const noticeDurationMs = 3_000

export function ProfileUpdatePopup({
  kind,
  onDismiss,
}: Readonly<{
  kind: ProfileUpdateKind
  onDismiss: () => void
}>) {
  const copy = updateCopy[kind]
  const Icon = kind === "email" ? MailCheck : UserRound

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
      data-kind={kind}
      data-profile-update-notice=""
      style={{ ["--pu-notice-ms" as string]: `${noticeDurationMs}ms` }}
    >
      <div role="status" aria-live="polite">
        <span className="sr-only">{copy.announcement}</span>
        <span aria-hidden="true" className={styles.icon}>
          <Icon />
        </span>
        <span aria-hidden="true" className={styles.text}>
          <b>{copy.title}</b>
          {copy.detail}
        </span>
        <strong aria-hidden="true">{copy.badge}</strong>
      </div>
      <button type="button" aria-label="Dismiss" onClick={onDismiss}>
        <X aria-hidden="true" />
      </button>
      <span aria-hidden="true" className={styles.progress} />
    </div>,
    portalTarget,
  )
}
