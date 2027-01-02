"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { Globe, Smartphone, X } from "lucide-react"

import {
  modernTimezone,
  timezoneOffsetLabel,
} from "@/features/reminders/domain/timezone"
import styles from "./timezone-changed-notice.module.css"

export type TimezoneChangeNotice = Readonly<{
  fromTimezone: string
  mode: "device" | "manual"
  toTimezone: string
}>

const noticeDurationMs = 3_200

function cityLabel(zone: string) {
  return modernTimezone(zone).replaceAll("_", " ").split("/").at(-1) ?? zone
}

export function TimezoneChangedNotice({
  change,
  onDismiss,
}: Readonly<{
  change: TimezoneChangeNotice
  onDismiss: () => void
}>) {
  const [now] = useState(() => new Date())
  const isDevice = change.mode === "device"
  const toCity = cityLabel(change.toTimezone)
  const offset = timezoneOffsetLabel(change.toTimezone, now)
  const announcement = isDevice
    ? `Time zone now follows this device (${toCity}, ${offset}).`
    : `Time zone updated to ${toCity} (${offset}).`

  useEffect(() => {
    const timer = window.setTimeout(onDismiss, noticeDurationMs)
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
      data-mode={change.mode}
      data-timezone-notice=""
      style={{ ["--tz-notice-ms" as string]: `${noticeDurationMs}ms` }}
    >
      <div role="status" aria-live="polite">
        <span className="sr-only">{announcement}</span>
        <span aria-hidden="true" className={styles.icon}>
          {isDevice ? <Smartphone /> : <Globe />}
        </span>
        <span aria-hidden="true" className={styles.text}>
          <b>{isDevice ? "Device time" : toCity}</b>
          <span className={styles.detail}>
            {isDevice ? toCity : "time zone set"}
          </span>
        </span>
        <strong aria-hidden="true">{offset}</strong>
      </div>
      <button type="button" aria-label="Dismiss" onClick={onDismiss}>
        <X aria-hidden="true" />
      </button>
      <span aria-hidden="true" className={styles.progress} />
    </div>,
    portalTarget,
  )
}
