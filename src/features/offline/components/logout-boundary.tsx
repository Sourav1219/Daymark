"use client"

import { useEffect, useState, type ReactNode } from "react"
import { SignOutScreen } from "@/app/(auth)/sign-out/sign-out-screen"
import { pendingLogoutCookie } from "@/features/authentication/config"
import {
  logoutEvent,
  logoutPending,
  notifyOtherTabs,
} from "../client/pending-logout"
import { lockPrivateOfflineData } from "../storage/offline-database"

export function LogoutBoundary({ children }: { children: ReactNode }) {
  const [pending, setPending] = useState(false)
  useEffect(() => {
    let running = false
    let retry: ReturnType<typeof setTimeout> | undefined
    let disposed = false
    async function finish() {
      if (!logoutPending() || disposed || running) return
      clearTimeout(retry)
      lockPrivateOfflineData()
      setPending(true)
      if (!navigator.onLine) return
      running = true
      try {
        const response = await fetch("/api/auth/sign-out", {
          method: "POST",
          credentials: "same-origin",
          headers: { "content-type": "application/json" },
          body: "{}",
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        })
        if (!response.ok || (await response.json()).success !== true)
          throw new Error("Sign out pending")
        document.cookie = `${pendingLogoutCookie}=; Path=/; Max-Age=0`
        notifyOtherTabs()
        location.replace("/sign-out?next=%2Ftoday")
      } catch {
        if (!disposed) retry = setTimeout(finish, 30000)
      } finally {
        running = false
      }
    }
    function otherTab(e: StorageEvent) {
      if (e.key !== logoutEvent) return
      lockPrivateOfflineData()
      if (logoutPending()) void finish()
      else location.replace("/sign-out?next=%2Ftoday")
    }
    void finish()
    window.addEventListener(logoutEvent, finish)
    window.addEventListener("online", finish)
    window.addEventListener("storage", otherTab)
    window.addEventListener("pageshow", finish)
    return () => {
      disposed = true
      clearTimeout(retry)
      window.removeEventListener(logoutEvent, finish)
      window.removeEventListener("online", finish)
      window.removeEventListener("storage", otherTab)
      window.removeEventListener("pageshow", finish)
    }
  }, [])
  return pending ? <SignOutScreen reason="offline" /> : children
}
