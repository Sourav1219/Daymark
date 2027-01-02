"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Image from "next/image"
import { BellOff, RefreshCw } from "lucide-react"
import { toast } from "sonner"

import {
  disablePushNotifications,
  enablePushNotifications,
  getActivePushSubscription,
  supportsPushNotifications,
} from "@/features/reminders/components/automatic-push-enrollment"
import type { NotificationChangeMode } from "./notification-changed-notice"

type PushStatus =
  | "blocked"
  | "blocked-with-subscription"
  | "checking"
  | "disabled"
  | "enabled"
  | "unavailable"

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

export function PushNotificationControl({
  publicKey,
  onChanged,
}: Readonly<{
  publicKey: string | null
  onChanged?: ((mode: NotificationChangeMode) => void) | undefined
}>) {
  const [status, setStatus] = useState<PushStatus>("checking")
  const [busy, setBusy] = useState(false)

  const revision = useRef(0)
  const refreshStatus = useCallback(async () => {
    if (!publicKey || !supportsPushNotifications()) {
      setStatus("unavailable")
      return
    }

    const check = ++revision.current
    const subscription = await getActivePushSubscription().catch(() => null)
    if (check !== revision.current) return
    if (Notification.permission === "denied") {
      setStatus(subscription ? "blocked-with-subscription" : "blocked")
      return
    }

    setStatus(
      Notification.permission === "granted" && subscription
        ? "enabled"
        : "disabled",
    )
  }, [publicKey])

  useEffect(() => {
    const initialCheck = window.setTimeout(() => void refreshStatus(), 0)
    window.addEventListener("focus", refreshStatus)
    return () => {
      window.clearTimeout(initialCheck)
      window.removeEventListener("focus", refreshStatus)
    }
  }, [refreshStatus])

  const enable = async () => {
    if (!publicKey || !supportsPushNotifications()) return

    revision.current++
    setBusy(true)
    try {
      const permission =
        Notification.permission === "default"
          ? await Notification.requestPermission()
          : Notification.permission

      if (permission !== "granted") {
        setStatus(permission === "denied" ? "blocked" : "disabled")
        toast.info("Browser notifications were not enabled")
        return
      }

      const enabled = await enablePushNotifications(publicKey)
      if (!enabled) {
        if (onChanged && !prefersReducedMotion()) {
          onChanged("failed")
        } else {
          toast.error("Notifications could not be enabled. Please try again.")
        }
        await refreshStatus()
        return
      }

      setStatus("enabled")
      if (onChanged && !prefersReducedMotion()) {
        onChanged("enabled")
      } else {
        toast.success("Browser notifications enabled")
      }
    } catch {
      if (onChanged && !prefersReducedMotion()) {
        onChanged("failed")
      } else {
        toast.error("Notifications could not be enabled. Please try again.")
      }
      await refreshStatus()
    } finally {
      revision.current++
      setBusy(false)
    }
  }

  const disable = async () => {
    revision.current++
    setBusy(true)
    try {
      const disabled = await disablePushNotifications()
      if (!disabled) {
        toast.error("Notifications could not be disabled. Please try again.")
        return
      }

      setStatus(Notification.permission === "denied" ? "blocked" : "disabled")
      if (onChanged && !prefersReducedMotion()) {
        onChanged("disabled")
      } else {
        toast.success("Browser notifications disabled")
      }
    } catch {
      toast.error("Notifications could not be disabled. Please try again.")
    } finally {
      revision.current++
      setBusy(false)
    }
  }

  const enabled = status === "enabled"
  const blocked = status === "blocked" || status === "blocked-with-subscription"
  const available = enabled || status === "disabled"
  return (
    <div className="pn-sheet">
      <div className="pn-control">
        <div>
          <strong>Browser notifications</strong>
          <small id="pn-detail" aria-live="polite">
            {busy
              ? "Updating…"
              : status === "checking"
                ? "Checking browser settings…"
                : blocked
                  ? "In-app reminders still work."
                  : status === "unavailable"
                    ? "Unavailable here. In-app reminders still work."
                    : enabled
                      ? "Get reminders even with Traketo closed."
                      : "Only reminders you create are sent. Your browser may ask for permission."}
          </small>
        </div>
        {available && (
          <button
            type="button"
            className="pn-toggle"
            role="switch"
            aria-checked={enabled}
            aria-label="Browser notifications"
            aria-describedby="pn-detail"
            disabled={busy}
            onClick={enabled ? disable : enable}
          />
        )}
      </div>
      {available && (
        <div className="pn-sample">
          <div className="pn-label">Notification preview</div>
          <div className="pn-preview">
            <Image
              src="/icons/traketo-icon-192.png"
              alt=""
              width={36}
              height={36}
              unoptimized
            />
            <div>
              <b>
                Traketo reminder <small>now</small>
              </b>
              <p>A task reminder is due. Open Traketo to review it.</p>
            </div>
          </div>
        </div>
      )}
      {blocked && (
        <div className="pn-blocked">
          <b>
            <BellOff size={17} />
            Blocked by your browser
          </b>
          <p>
            Open site settings in your browser, allow notifications for Traketo,
            then check again.
          </p>
          <button type="button" disabled={busy} onClick={refreshStatus}>
            <RefreshCw size={14} />
            Check again
          </button>
          {status === "blocked-with-subscription" && (
            <button type="button" disabled={busy} onClick={disable}>
              Remove subscription
            </button>
          )}
        </div>
      )}
    </div>
  )
}
