"use client"

import { useEffect, useLayoutEffect, useState } from "react"
import { createPortal } from "react-dom"
import { AlertCircle, BellOff, BellRing, X } from "lucide-react"

import styles from "./notification-changed-notice.module.css"

export type NotificationChangeMode = "enabled" | "disabled" | "failed"

export function NotificationChangedNotice({
  mode,
  onDismiss,
}: Readonly<{
  mode: NotificationChangeMode
  onDismiss: () => void
}>) {
  const isEnabled = mode === "enabled"
  const isFailed = mode === "failed"
  const durationMs = isFailed ? 3_800 : 3_200
  const [bottomOffset, setBottomOffset] = useState<number | null>(null)
  const announcement = isEnabled
    ? "Browser notifications enabled."
    : isFailed
      ? "Notifications could not be enabled. Please try again."
      : "Browser notifications disabled."

  // Float cleanly above the open Notifications sheet so neither the switch
  // nor the preview card is covered; fall back above the tab bar if closed.
  useLayoutEffect(() => {
    const update = () => {
      const sheet = document.querySelector<HTMLElement>(".pf-sheet")
      if (sheet) {
        const frame = sheet.closest("#app-device-viewport")
        const frameBottom =
          frame?.getBoundingClientRect().bottom ?? window.innerHeight
        const sheetTop = sheet.getBoundingClientRect().top
        setBottomOffset(Math.max(98, Math.round(frameBottom - sheetTop + 18)))
      } else {
        setBottomOffset(null)
      }
    }
    update()
    window.addEventListener("resize", update)
    return () => window.removeEventListener("resize", update)
  }, [])

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, durationMs)
    return () => window.clearTimeout(timer)
  }, [durationMs, onDismiss])

  const portalTarget =
    typeof document !== "undefined"
      ? (document.getElementById("app-device-viewport") ?? document.body)
      : null
  if (!portalTarget) return null

  return createPortal(
    <div
      className={styles.notice}
      data-mode={mode}
      data-notification-notice=""
      style={{
        ...(bottomOffset ? { bottom: `${bottomOffset}px` } : {}),
        ["--pn-notice-ms" as string]: `${durationMs}ms`,
      }}
    >
      <div role="status" aria-live="polite">
        <span className="sr-only">{announcement}</span>
        <span aria-hidden="true" className={styles.icon}>
          {isEnabled ? <BellRing /> : isFailed ? <AlertCircle /> : <BellOff />}
        </span>
        <span aria-hidden="true" className={styles.text}>
          {isFailed ? (
            <b>Couldn&apos;t enable</b>
          ) : (
            <>
              <b>Notifications</b>
              {isEnabled ? "enabled" : "muted"}
            </>
          )}
        </span>
        <strong aria-hidden="true">
          {isEnabled ? "On" : isFailed ? "Retry" : "Off"}
        </strong>
      </div>
      <button type="button" aria-label="Dismiss" onClick={onDismiss}>
        <X aria-hidden="true" />
      </button>
      <span aria-hidden="true" className={styles.progress} />
    </div>,
    portalTarget,
  )
}
