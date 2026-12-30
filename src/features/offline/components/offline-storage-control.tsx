"use client"

import { useEffect, useState } from "react"
import { LockKeyhole, Trash2 } from "lucide-react"

import { useOptionalOffline } from "./offline-provider"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  clearPrivateOfflineData,
  enablePrivateOfflineData,
  getOfflineStorageStatus,
  offlineStorageChangedEvent,
  offlinePasscodeMinLength,
  unlockPrivateOfflineData,
} from "@/features/offline/storage/offline-database"

export function OfflineStorageControl({
  onCleared,
}: {
  onCleared?: () => void
}) {
  const offline = useOptionalOffline()
  const [status, setStatus] = useState({ enabled: false, locked: false })
  const [passcode, setPasscode] = useState("")
  const [message, setMessage] = useState<string | null>(null)
  const [pending, setPending] = useState(false)

  useEffect(() => {
    const refresh = () => void getOfflineStorageStatus().then(setStatus)
    refresh()
    window.addEventListener(offlineStorageChangedEvent, refresh)
    return () => window.removeEventListener(offlineStorageChangedEvent, refresh)
  }, [])

  // The stricter minimum applies only when creating a passcode. Unlocking
  // accepts any non-empty value so passcodes chosen before the minimum was
  // raised stay usable instead of locking their owner out.
  const minimumLength = status.enabled ? 1 : offlinePasscodeMinLength

  async function submit() {
    setPending(true)
    setMessage(null)
    try {
      if (status.enabled) {
        if (!(await unlockPrivateOfflineData(passcode, offline?.scope.key))) {
          setMessage("The offline passcode is incorrect.")
          return
        }
      } else {
        await enablePrivateOfflineData(passcode, offline?.scope.key)
      }
      setPasscode("")
      setStatus(await getOfflineStorageStatus())
      setMessage(
        status.enabled
          ? "Offline data is unlocked for this browser session."
          : "Encrypted offline storage is enabled. Unlock it after this page reloads.",
      )
      if (!status.enabled) window.location.reload()
    } catch (error) {
      setMessage(
        error instanceof Error ? error.message : "Offline storage failed.",
      )
    } finally {
      setPending(false)
    }
  }

  async function clear() {
    setPending(true)
    setMessage(null)
    try {
      await clearPrivateOfflineData()
      setStatus({ enabled: false, locked: false })
      setPasscode("")
      setMessage("All offline task data was cleared from this device.")
      onCleared?.()
    } catch {
      setMessage("Offline data could not be cleared. Please try again.")
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="grid gap-3">
      <p className="text-sm text-ink-muted">
        Offline storage is optional and encrypted. Snapshots expire after seven
        days. Queued changes stay until synced or cleared.
      </p>
      <Input
        aria-label={
          status.enabled ? "Offline passcode" : "Create offline passcode"
        }
        autoComplete="off"
        disabled={pending}
        maxLength={128}
        minLength={minimumLength}
        onChange={(event) => setPasscode(event.target.value)}
        placeholder={
          status.enabled
            ? "Enter passcode to unlock"
            : `Create passcode (${offlinePasscodeMinLength}+ characters)`
        }
        type="password"
        value={passcode}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={pending || passcode.length < minimumLength}
          onClick={submit}
          type="button"
        >
          <LockKeyhole aria-hidden="true" />
          {status.enabled
            ? "Unlock offline data"
            : "Enable encrypted offline data"}
        </Button>
        <Button
          disabled={pending || !status.enabled}
          onClick={clear}
          type="button"
          variant="outline"
        >
          <Trash2 aria-hidden="true" /> Clear offline data
        </Button>
      </div>
      {message ? (
        <p className="text-sm text-ink-muted" role="status">
          {message}
        </p>
      ) : null}
    </div>
  )
}
