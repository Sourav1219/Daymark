"use client"

import { useEffect, useState } from "react"

import type { ShellStatus } from "@/components/shell/shell-status"

const refreshMs = 30_000

export type ShellSignals = Readonly<{
  missedToday: number
  /** Milliseconds to add to Date.now() to get the server's clock. */
  serverOffset: number
  timer: ShellStatus["timer"]
}>

const quiet: ShellSignals = { missedToday: 0, serverOffset: 0, timer: null }

/**
 * The bottom bar's signals: today's missed tasks and any running or paused
 * focus session. Fetched when the page changes, when the app comes back
 * into view, and every 30 seconds while it is visible. A failed fetch
 * (offline, signed out) keeps what was last known.
 */
export function useShellStatus(pathname: string): ShellSignals {
  const [signals, setSignals] = useState<ShellSignals>(quiet)

  useEffect(() => {
    let controller: AbortController | null = null
    let timer = 0

    async function load() {
      if (document.visibilityState === "hidden") return
      controller?.abort()
      const current = new AbortController()
      controller = current
      try {
        const sentAt = Date.now()
        const response = await fetch("/api/shell/status", {
          cache: "no-store",
          credentials: "same-origin",
          signal: current.signal,
        })
        if (!response.ok) return
        const body = (await response.json()) as ShellStatus
        const receivedAt = Date.now()
        setSignals({
          missedToday: Math.max(0, body.missedToday | 0),
          serverOffset:
            new Date(body.serverNow).getTime() - (sentAt + receivedAt) / 2,
          timer: body.timer,
        })
      } catch {
        // Offline or aborted: keep the last known signals.
      }
    }

    function onVisible() {
      if (document.visibilityState === "visible") void load()
    }

    void load()
    timer = window.setInterval(() => void load(), refreshMs)
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener("focus", onVisible)
    return () => {
      controller?.abort()
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener("focus", onVisible)
    }
  }, [pathname])

  return signals
}
