"use client"

import { useRouter } from "next/navigation"
import { useEffect } from "react"

import { resumeSuspendedTimerAction } from "@/features/timer/application/actions"
import {
  cancelTimerNotification,
  scheduleTimerNotification,
} from "@/lib/platform/platform-bridge"

/** Holds the id of the timer this tab is running (set by the Timer route). */
export const activeTimerStorageKey = "traketo.active-timer-session"
export const legacyActiveTimerStorageKey = "daymark.active-timer-session"
/** Written on page exit; read back by the next page load in the same tab. */
export const suspendedTimerStorageKey = "traketo.suspended-timer"

// A second tab may see the running session while the owner's exit
// request is still in flight. Viewing it must not claim it for auto-resume.
export function trackRunningTimer(sessionId: string | null) {
  window.sessionStorage.removeItem(legacyActiveTimerStorageKey)
  if (sessionId) window.sessionStorage.setItem(activeTimerStorageKey, sessionId)
  else window.sessionStorage.removeItem(activeTimerStorageKey)
}

/** A reload is a return within this window; anything later is left paused. */
const resumeAfterExitWindowMs = 60_000
/** The exit beacon and the reloaded page race; retry once if it lands late. */
const lateSuspendRetryMs = 1_500

type SuspendedTimer = Readonly<{ at: number; sessionId: string }>

function readSuspendedTimer(): SuspendedTimer | null {
  const raw = window.sessionStorage.getItem(suspendedTimerStorageKey)
  if (!raw) return null
  window.sessionStorage.removeItem(suspendedTimerStorageKey)
  try {
    const value: unknown = JSON.parse(raw)
    if (
      typeof value === "object" &&
      value !== null &&
      "at" in value &&
      "sessionId" in value &&
      typeof value.at === "number" &&
      typeof value.sessionId === "string"
    ) {
      return { at: value.at, sessionId: value.sessionId }
    }
  } catch {
    // A malformed marker is treated as absent.
  }
  return null
}

/**
 * Keeps a running timer honest across page exits. Leaving the page (closing
 * the tab, reloading, navigating off-site) pauses the timer through a beacon,
 * so a closed tab stops accruing time. When the same tab loads again shortly
 * after — a reload — the timer resumes as if nothing happened.
 */
export function TimerLifecycleBoundary() {
  const router = useRouter()

  useEffect(() => {
    let cancelled = false
    let retryTimeout: number | undefined

    async function resumeAfterReload() {
      const suspended = readSuspendedTimer()
      if (!suspended) return
      if (Date.now() - suspended.at > resumeAfterExitWindowMs) return

      for (let attempt = 0; attempt < 2 && !cancelled; attempt += 1) {
        const result = await resumeSuspendedTimerAction({
          sessionId: suspended.sessionId,
        }).catch(() => null)
        if (cancelled || !result?.ok) return
        if (result.data.outcome === "resumed") {
          window.sessionStorage.setItem(
            activeTimerStorageKey,
            suspended.sessionId,
          )
          const { completionAt } = result.data
          if (completionAt && completionAt > Date.now()) {
            void scheduleTimerNotification({
              targetTimestamp: completionAt,
              title: "Timer complete",
              body: "Open Traketo to finish your session.",
            })
          }
          router.refresh()
          return
        }
        if (result.data.outcome !== "running") return
        // Still running: the exit pause has not been applied yet. Give the
        // beacon a moment to land, then try once more.
        await new Promise<void>((resolve) => {
          retryTimeout = window.setTimeout(resolve, lateSuspendRetryMs)
        })
      }
    }

    void resumeAfterReload()

    let suspendRequested = false
    const suspendActiveTimer = () => {
      if (suspendRequested) return
      const sessionId =
        window.sessionStorage.getItem(activeTimerStorageKey) ??
        window.sessionStorage.getItem(legacyActiveTimerStorageKey)
      if (!sessionId) return
      window.sessionStorage.removeItem(legacyActiveTimerStorageKey)
      suspendRequested = true
      void cancelTimerNotification()
      window.sessionStorage.setItem(
        suspendedTimerStorageKey,
        JSON.stringify({ at: Date.now(), sessionId } satisfies SuspendedTimer),
      )

      const payload = JSON.stringify({ sessionId })
      try {
        if (navigator.sendBeacon?.("/api/timer/suspend", payload)) return
      } catch {
        // Some browsers reject the beacon synchronously. Try keepalive below.
      }

      void fetch("/api/timer/suspend", {
        body: payload,
        credentials: "same-origin",
        headers: { "Content-Type": "text/plain;charset=UTF-8" },
        keepalive: true,
        method: "POST",
      }).catch(() => undefined)
    }

    // A page restored from the back/forward cache never re-mounts, so pick
    // the timer back up here too.
    const handlePageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return
      suspendRequested = false
      void resumeAfterReload()
    }

    window.addEventListener("beforeunload", suspendActiveTimer)
    window.addEventListener("pagehide", suspendActiveTimer)
    window.addEventListener("pageshow", handlePageShow)
    return () => {
      cancelled = true
      window.clearTimeout(retryTimeout)
      window.removeEventListener("beforeunload", suspendActiveTimer)
      window.removeEventListener("pagehide", suspendActiveTimer)
      window.removeEventListener("pageshow", handlePageShow)
    }
  }, [router])

  return null
}
