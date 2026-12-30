"use client"

import { useTransition } from "react"
import { logoutAction } from "@/features/authentication/application/actions"
import { parkOfflineChanges } from "@/features/offline/storage/offline-database"
import { logger } from "@/lib/observability/logger"
import { useOptionalOffline } from "./offline-provider"
import { deferLogout, notifyOtherTabs } from "../client/pending-logout"

export function useLogout() {
  const [pending, startTransition] = useTransition()
  const offline = useOptionalOffline()
  const logout = () => {
    startTransition(async () => {
      try {
        await offline?.syncBeforeLogout()
      } catch {
        logger.warn("offline.logout_sync_deferred")
      }
      try {
        await parkOfflineChanges()
      } catch (error) {
        logger.error(
          "offline.logout_cleanup_failed",
          error instanceof Error ? error : undefined,
        )
      }
      if (!navigator.onLine) {
        deferLogout()
        notifyOtherTabs()
        return
      }
      try {
        await logoutAction()
      } catch (error) {
        // Next redirects are handled by the router. Network failures must
        // leave the local session locked until the server can be reached.
        if (error instanceof TypeError || !navigator.onLine) {
          deferLogout()
          return
        }
        throw error
      } finally {
        notifyOtherTabs()
      }
    })
  }
  return { logout, pending }
}
