"use client"

import { useEffect } from "react"
import { createPortal } from "react-dom"
import { Check, Coffee, Pause, Play } from "lucide-react"

export type TimerSessionNotice =
  | { kind: "started"; label: "Focus started" | "Break started" }
  | { kind: "paused" | "resumed" | "subject-updated" }
  | { kind: "saved"; durationMs: number }
  | { kind: "break"; durationMs: number }

const noticeIcons = {
  started: Play,
  paused: Pause,
  resumed: Play,
  saved: Check,
  break: Coffee,
  "subject-updated": Check,
}

function formatNoticeDuration(milliseconds: number) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1_000))
  const hours = Math.floor(totalSeconds / 3_600)
  const minutes = Math.floor((totalSeconds % 3_600) / 60)

  if (hours > 0) return `${hours} hr ${minutes} min`
  if (minutes > 0) return `${minutes} min`
  return `${totalSeconds} sec`
}

export function TimerSessionPill({
  inFocusView = false,
  notice,
  onDismiss,
}: Readonly<{
  inFocusView?: boolean
  notice: TimerSessionNotice
  onDismiss: () => void
}>) {
  useEffect(() => {
    const timeout = window.setTimeout(onDismiss, 3_500)
    return () => window.clearTimeout(timeout)
  }, [notice, onDismiss])

  const Icon = noticeIcons[notice.kind]
  const label =
    notice.kind === "started"
      ? notice.label
      : notice.kind === "saved"
        ? `Session saved · ${formatNoticeDuration(notice.durationMs)}`
        : notice.kind === "break"
          ? `Break started · ${formatNoticeDuration(notice.durationMs)} saved`
          : {
              paused: "Timer paused",
              resumed: "Timer resumed",
              "subject-updated": "Subject updated",
            }[notice.kind]

  const pill = (
    <div className="timer-session-pill__position">
      <p className="timer-session-pill" role="status">
        <Icon aria-hidden="true" />
        {label}
      </p>
    </div>
  )

  return inFocusView
    ? pill
    : createPortal(
        pill,
        document.getElementById("app-device-viewport") ?? document.body,
      )
}
