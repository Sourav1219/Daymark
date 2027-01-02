"use client"

import { useEffect, useLayoutEffect, useState } from "react"
import { createPortal } from "react-dom"
import { AlertCircle, BellOff, BellRing, X } from "lucide-react"

import styles from "./notification-changed-notice.module.css"

export type NotificationChangeMode = "enabled" | "disabled" | "failed"

const SHEET_GAP_PX = 20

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

  // Float cleanly above the open Notifications sheet and track its height
  // with ResizeObserver (the toggle detail text grows from 1 line "Updating…"
  // back to 2 lines right as the notice mounts, which used to make it touch
  // the sheet edge).
  useLayoutEffect(() => {
    const update = () => {
      const sheet = document.querySelector<HTMLElement>(".pf-sheet")
      if (sheet) {
        const frame = sheet.closest("#app-device-viewport")
        const frameBottom =
          frame?.getBoundingClientRect().bottom ?? window.innerHeight
        const sheetTop = sheet.getBoundingClientRect().top
        setBottomOffset(
          Math.max(98, Math.round(frameBottom - sheetTop + SHEET_GAP_PX)),
        )
      } else {
        setBottomOffset(null)
      }
    }
    update()

    const sheet = document.querySelector<HTMLElement>(".pf-sheet")
    const observer =
      sheet && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(update)
        : null
    if (sheet && observer) observer.observe(sheet)

    // Re-measure once the sheet slide/reflow settles on initial open.
    const raf = window.requestAnimationFrame(update)
    const settleTimer = window.setTimeout(update, 360)
    window.addEventListener("resize", update)
    return () => {
      observer?.disconnect()
      window.cancelAnimationFrame(raf)
      window.clearTimeout(settleTimer)
      window.removeEventListener("resize", update)
    }
  }, [mode])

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
      <div role="status" aria-live="polite" className={styles.content}>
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
        <strong aria-hidden="true" className={styles.badge}>
          {isEnabled ? "On" : isFailed ? "Retry" : "Off"}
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
