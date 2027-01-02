"use client"

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { Eye, EyeOff, LogOut, Power, Users, X } from "lucide-react"

import styles from "./group-study-notice.module.css"

export type GroupStudyNoticeState =
  | Readonly<{
      joinCode?: string | undefined
      kind: "created"
      roomName?: string | undefined
    }>
  | Readonly<{ kind: "privacy-on" }>
  | Readonly<{ kind: "privacy-off" }>
  | Readonly<{ kind: "left"; savedLabel?: string | null | undefined }>
  | Readonly<{
      kind: "ended"
      participantCount?: number | undefined
      savedLabel?: string | null | undefined
    }>

function durationFor(kind: GroupStudyNoticeState["kind"]) {
  if (kind === "privacy-on" || kind === "privacy-off") return 2_800
  if (kind === "ended") return 3_600
  return 3_200
}

export function GroupStudyNotice({
  notice,
  onDismiss,
}: Readonly<{
  notice: GroupStudyNoticeState
  onDismiss: () => void
}>) {
  const durationMs = durationFor(notice.kind)

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, durationMs)
    return () => window.clearTimeout(timer)
  }, [durationMs, notice, onDismiss])

  const portalTarget =
    typeof document !== "undefined"
      ? (document.getElementById("app-device-viewport") ?? document.body)
      : null
  if (!portalTarget) return null

  const { badge, detail, icon, label, title } = (() => {
    switch (notice.kind) {
      case "created":
        return {
          badge: notice.joinCode ?? "Live",
          detail: notice.roomName ? `· ${notice.roomName}` : "ready to share",
          icon: <Users aria-hidden="true" />,
          label: notice.joinCode
            ? `Room created. Code ${notice.joinCode}.`
            : "Room created.",
          title: "Room created",
        }
      case "privacy-on":
        return {
          badge: "Hidden",
          detail: "on",
          icon: <EyeOff aria-hidden="true" />,
          label: "Privacy mode on. Subjects are masked as Focusing.",
          title: "Privacy mode",
        }
      case "privacy-off":
        return {
          badge: "Visible",
          detail: "off",
          icon: <Eye aria-hidden="true" />,
          label: "Privacy mode off. Study subjects are visible.",
          title: "Privacy mode",
        }
      case "left":
        return {
          badge: notice.savedLabel ? `${notice.savedLabel} saved` : "Left",
          detail: "room",
          icon: <LogOut aria-hidden="true" />,
          label: notice.savedLabel
            ? `Left room. ${notice.savedLabel} saved to today.`
            : "Left room.",
          title: "Left",
        }
      case "ended":
        return {
          badge: notice.savedLabel ? `${notice.savedLabel} saved` : "Closed",
          detail: "ended",
          icon: <Power aria-hidden="true" />,
          label: notice.savedLabel
            ? `Room ended for everyone. ${notice.savedLabel} saved to today.`
            : "Room ended for everyone.",
          title: "Room",
        }
    }
  })()

  return createPortal(
    <div
      className={styles.notice}
      data-group-study-notice=""
      data-kind={notice.kind}
      style={{ ["--gs-notice-ms" as string]: `${durationMs}ms` }}
    >
      <div role="status" aria-live="polite">
        <span className="sr-only">{label}</span>
        <span aria-hidden="true" className={styles.icon}>
          {icon}
        </span>
        <span aria-hidden="true" className={styles.text}>
          <b>{title}</b>
          <span className={styles.detail}>{detail}</span>
        </span>
        <strong aria-hidden="true">{badge}</strong>
      </div>
      <button type="button" aria-label="Dismiss" onClick={onDismiss}>
        <X aria-hidden="true" />
      </button>
      <span aria-hidden="true" className={styles.progress} />
    </div>,
    portalTarget,
  )
}
