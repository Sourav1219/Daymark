"use client"

import {
  useActionState,
  useCallback,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react"
import { createPortal } from "react-dom"
import { notifyOtherTabs } from "@/features/offline/client/pending-logout"
import { useOptionalOffline } from "@/features/offline/components/offline-provider"
import { OfflineStorageControl } from "@/features/offline/components/offline-storage-control"
import {
  consumePendingOfflineNotice,
  OfflineStorageNotice,
  type OfflineStorageNoticeMode,
} from "@/features/offline/components/offline-storage-notice"
import { useRouter } from "next/navigation"
import {
  AlertCircle,
  Bell,
  ChevronRight,
  Clock,
  Download,
  Eye,
  EyeOff,
  Globe,
  HardDrive,
  LogOut,
  Mail,
  Monitor,
  MonitorSmartphone,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Tablet,
  Trash2,
  X,
} from "lucide-react"
import { toast } from "sonner"

import { ConfirmationDialog } from "@/components/system/confirmation-dialog"
import { MutationSubmitButton } from "@/components/system/mutation-submit-button"
import { Button } from "@/components/ui/button"
import { Label } from "@/components/ui/label"
import {
  deleteAccountAction,
  listActiveSessionsAction,
  resetAccountDataAction,
  revokeSessionAction,
  signOutEverywhereAction,
  type DeleteAccountState,
  type SessionView,
} from "@/features/authentication/application/account-security-actions"
import { ACTIVE_SESSIONS_CHANGED_EVENT } from "@/features/authentication/client/session-events"
import { ConsentStatusPopup } from "@/features/authentication/ui/consent-status-popup"
import { AccountExportDialog } from "@/features/authentication/ui/account-export-dialog"
import resetSheetStyles from "@/features/authentication/ui/reset-account-sheet.module.css"
import {
  clearPrivateOfflineData,
  parkOfflineChanges,
  getOfflineStorageStatus,
} from "@/features/offline/storage/offline-database"
import {
  updateEmailRemindersAction,
  type EmailReminderConsent,
} from "@/features/reminders/application/actions"
import {
  disablePushNotifications,
  enablePushNotifications,
  getActivePushSubscription,
  supportsPushNotifications,
} from "@/features/reminders/components/automatic-push-enrollment"

// ─── helpers ──────────────────────────────────────────────────────────────────

const SESSION_LIST_REFRESH_INTERVAL_MS = 5 * 60 * 1_000

type DeviceKind = "mobile" | "tablet" | "desktop"

function deviceKind(userAgent: string | null): DeviceKind {
  if (!userAgent) return "desktop"
  if (/iphone|android(?!.*tablet)|mobile/iu.test(userAgent)) return "mobile"
  if (/ipad|tablet/iu.test(userAgent)) return "tablet"
  return "desktop"
}

function deviceLabel(userAgent: string | null): {
  name: string
  kind: DeviceKind
} {
  if (!userAgent) return { kind: "desktop", name: "Unknown device" }
  if (/curl\//iu.test(userAgent))
    return { kind: "desktop", name: "Command-line session" }

  const browser = /edg\//iu.test(userAgent)
    ? "Edge"
    : /(?:chrome|crios)\//iu.test(userAgent)
      ? "Chrome"
      : /safari\//iu.test(userAgent)
        ? "Safari"
        : /firefox\//iu.test(userAgent)
          ? "Firefox"
          : "Browser"

  const platform = /iphone/iu.test(userAgent)
    ? "iPhone"
    : /ipad/iu.test(userAgent)
      ? "iPad"
      : /macintosh|mac os/iu.test(userAgent)
        ? "macOS"
        : /android/iu.test(userAgent)
          ? "Android"
          : /windows/iu.test(userAgent)
            ? "Windows"
            : /linux/iu.test(userAgent)
              ? "Linux"
              : null

  const kind = deviceKind(userAgent)
  const name = platform ? `${browser} on ${platform}` : browser
  return { kind, name }
}

function timeAgo(iso: string): string {
  const seconds = Math.floor((Date.now() - new Date(iso).getTime()) / 1000)
  if (seconds < 60) return "just now"
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ago`
  const days = Math.floor(hours / 24)
  return `${days}d ago`
}

// ─── SessionsCard ──────────────────────────────────────────────────────────────

// ─── SecurityDataPanel ────────────────────────────────────────────────────────

export function SecurityDataPanel({
  currentSessionId,
  emailReminderConsent,
  hasPassword = true,
  initialSessions,
  pushPublicKey = null,
}: Readonly<{
  currentSessionId: string | null
  emailReminderConsent: EmailReminderConsent
  hasPassword?: boolean
  initialSessions: readonly SessionView[]
  pushPublicKey?: string | null
}>) {
  const [activeTab, setActiveTab] = useState<"sessions" | "consent">("sessions")

  return (
    <div className="security-data-panel">
      {/* Segmented Tab Switcher */}
      <div className="security-panel-tabs" role="tablist">
        <button
          aria-controls="security-panel-sessions"
          aria-selected={activeTab === "sessions"}
          className={`security-panel-tab ${
            activeTab === "sessions" ? "security-panel-tab--active" : ""
          }`}
          id="security-tab-sessions"
          onClick={() => setActiveTab("sessions")}
          role="tab"
          type="button"
        >
          <MonitorSmartphone aria-hidden="true" />
          <span>Active Sessions</span>
          <span className="security-panel-tab__badge">
            {initialSessions.length}
          </span>
        </button>
        <button
          aria-controls="security-panel-consent"
          aria-selected={activeTab === "consent"}
          className={`security-panel-tab ${
            activeTab === "consent" ? "security-panel-tab--active" : ""
          }`}
          id="security-tab-consent"
          onClick={() => setActiveTab("consent")}
          role="tab"
          type="button"
        >
          <SlidersHorizontal aria-hidden="true" />
          <span>Consent &amp; Data</span>
        </button>
      </div>

      {activeTab === "sessions" ? (
        <div
          aria-labelledby="security-tab-sessions"
          id="security-panel-sessions"
          role="tabpanel"
        >
          <SessionsCard
            currentSessionId={currentSessionId}
            initialSessions={initialSessions}
          />
        </div>
      ) : (
        <div
          aria-labelledby="security-tab-consent"
          className="security-consent-panel"
          id="security-panel-consent"
          role="tabpanel"
        >
          <ConsentControlsCard
            emailReminderConsent={emailReminderConsent}
            pushPublicKey={pushPublicKey}
          />
          <DataCard />
          <ResetAccountDataCard />
          <DeleteAccountCard hasPassword={hasPassword} />
        </div>
      )}
    </div>
  )
}

type ConsentKind = "email" | "offline" | "push"

type ConsentChange = Readonly<{
  enabled: boolean
  kind: ConsentKind
}>

const consentDateFormat = new Intl.DateTimeFormat("en-US", {
  day: "numeric",
  month: "short",
  year: "numeric",
})
const consentTimeFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  hour12: true,
  minute: "2-digit",
})

/** "Aug 24, 2026 · 9:18 AM" in the viewer's local time. */
function formatConsentTimestamp(iso: string): string {
  const date = new Date(iso)
  return `${consentDateFormat.format(date)} · ${consentTimeFormat.format(date)}`
}

function emailConsentDetail(consent: EmailReminderConsent): string {
  if (!consent.changedAt) {
    return consent.enabled ? "On since you created your account" : "Withdrawn"
  }
  const at = formatConsentTimestamp(consent.changedAt)
  return consent.enabled ? `Consent given: ${at}` : `Consent withdrawn: ${at}`
}

export function ConsentControlsCard({
  compact = false,
  emailReminderConsent,
  pushPublicKey,
}: Readonly<{
  compact?: boolean
  emailReminderConsent: EmailReminderConsent
  pushPublicKey: string | null
}>) {
  const [showPasscode, setShowPasscode] = useState(false)
  const [emailConsent, setEmailConsent] = useState(emailReminderConsent)
  const [consentPush, setConsentPush] = useState(false)
  // Offline storage lives in this browser only; null until IndexedDB answers.
  const [consentOffline, setConsentOffline] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [statusPopup, setStatusPopup] = useState<ConsentChange | null>(null)
  const offlineNoticeSeq = useRef(0)
  const [offlineNotice, setOfflineNotice] = useState<{
    id: number
    mode: OfflineStorageNoticeMode
  } | null>(null)
  const pushAvailable = Boolean(pushPublicKey)

  const showOfflineNotice = useCallback((mode: OfflineStorageNoticeMode) => {
    setStatusPopup(null)
    offlineNoticeSeq.current += 1
    setOfflineNotice({ id: offlineNoticeSeq.current, mode })
  }, [])

  const showStatusPopup = useCallback((change: ConsentChange) => {
    setOfflineNotice(null)
    setStatusPopup(change)
  }, [])

  const dismissOfflineNotice = useCallback(() => setOfflineNotice(null), [])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const pending = consumePendingOfflineNotice()
      if (pending) showOfflineNotice(pending)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [showOfflineNotice])

  useEffect(() => {
    let cancelled = false
    void getOfflineStorageStatus()
      .then((status) => {
        if (!cancelled) {
          setConsentOffline(status.enabled)
          if (status.enabled && status.locked) setShowPasscode(true)
        }
      })
      .catch(() => {
        if (!cancelled) setConsentOffline(false)
      })

    const initialCheck = window.setTimeout(() => {
      if (!pushPublicKey || !supportsPushNotifications()) return

      void getActivePushSubscription()
        .then((subscription) => {
          if (cancelled) return
          setConsentPush(
            Notification.permission === "granted" && Boolean(subscription),
          )
        })
        .catch(() => undefined)
    }, 0)

    return () => {
      cancelled = true
      window.clearTimeout(initialCheck)
    }
  }, [pushPublicKey])

  const applyConsentChange = async (change: ConsentChange) => {
    const { enabled, kind } = change

    if (kind === "offline" && enabled) {
      setShowPasscode((value) => !value)
      return
    }

    setBusy(true)
    try {
      if (kind === "email") {
        const result = await updateEmailRemindersAction({
          enabled,
          expectedVersion: emailConsent.version,
        })
        if (!result.ok) {
          toast.error(result.error.message)
          return
        }
        setEmailConsent(result.data)
      } else if (kind === "push") {
        if (!pushPublicKey || !supportsPushNotifications()) {
          showStatusPopup({ enabled: false, kind: "push" })
          return
        }

        if (enabled) {
          const permission =
            Notification.permission === "default"
              ? await Notification.requestPermission()
              : Notification.permission
          if (permission !== "granted") {
            showStatusPopup({ enabled: false, kind: "push" })
            return
          }
          if (!(await enablePushNotifications(pushPublicKey))) {
            showStatusPopup({ enabled: false, kind: "push" })
            return
          }
        } else if (!(await disablePushNotifications())) {
          showStatusPopup({ enabled: true, kind: "push" })
          return
        }
        setConsentPush(enabled)
      } else {
        await clearPrivateOfflineData()
        setConsentOffline(false)
        setShowPasscode(false)
      }
      showStatusPopup(change)
    } catch {
      showStatusPopup({
        enabled:
          kind === "email"
            ? emailConsent.enabled
            : kind === "push"
              ? consentPush
              : Boolean(consentOffline),
        kind,
      })
    } finally {
      setBusy(false)
    }
  }

  const dismissStatusPopup = useCallback(() => setStatusPopup(null), [])

  const feedback = statusPopup ? (
    <ConsentStatusPopup
      enabled={statusPopup.enabled}
      key={`${statusPopup.kind}-${statusPopup.enabled}`}
      kind={statusPopup.kind}
      onDismiss={dismissStatusPopup}
    />
  ) : offlineNotice ? (
    <OfflineStorageNotice
      key={offlineNotice.id}
      mode={offlineNotice.mode}
      onDismiss={dismissOfflineNotice}
    />
  ) : null
  if (compact)
    return (
      <>
        <ul className="pf-card pf-list">
          <li>
            <label className="pf-row">
              <DataLabel
                icon={Mail}
                title="Email reminders"
                detail="For scheduled tasks."
              />
              <span className="security-switch">
                <input
                  type="checkbox"
                  aria-label="Email reminders"
                  checked={emailConsent.enabled}
                  disabled={busy}
                  onChange={(event) =>
                    void applyConsentChange({
                      enabled: event.target.checked,
                      kind: "email",
                    })
                  }
                />
                <span className="security-switch-slider">
                  <span className="security-switch-thumb" />
                </span>
              </span>
            </label>
          </li>
          <li>
            <button
              type="button"
              className="pf-row"
              aria-expanded={showPasscode}
              aria-controls="pf-storage"
              onClick={() => setShowPasscode((value) => !value)}
            >
              <DataLabel
                icon={HardDrive}
                tone="mint"
                title="Offline storage"
                detail={
                  consentOffline
                    ? "Encrypted on this device."
                    : "Save recent tasks on this device."
                }
              />
              <ChevronRight className="pf-chevron" aria-hidden="true" />
            </button>
            <div id="pf-storage" hidden={!showPasscode}>
              {showPasscode && (
                <OfflineStorageControl
                  onCleared={() => setConsentOffline(false)}
                  onNotice={showOfflineNotice}
                />
              )}
            </div>
          </li>
        </ul>
        {feedback}
      </>
    )
  return (
    <section
      aria-labelledby="consent-controls-heading"
      className="security-consent-card"
    >
      <div className="security-card-heading">
        <span className="security-card-heading__icon">
          <SlidersHorizontal aria-hidden="true" />
        </span>
        <div>
          <div className="security-card-heading__title">
            <h3 id="consent-controls-heading">Consent Controls</h3>
          </div>
          <p>Manage optional processing permissions for your account.</p>
        </div>
      </div>

      <div className="security-consent-items">
        {/* Email Reminders */}
        <div className="security-consent-item">
          <div className="security-consent-item__top">
            <span className="security-consent-item__icon security-consent-item__icon--blue">
              <Mail aria-hidden="true" />
            </span>
            <div className="security-consent-item__info">
              <h4>Email Task Reminders</h4>
              <p>Receive scheduled quest reminders and daily task digests.</p>
            </div>
            <label
              aria-label="Toggle email reminders"
              className="security-switch"
            >
              <input
                checked={emailConsent.enabled}
                disabled={busy}
                onChange={(event) =>
                  void applyConsentChange({
                    enabled: event.target.checked,
                    kind: "email",
                  })
                }
                type="checkbox"
              />
              <span className="security-switch-slider">
                <span className="security-switch-thumb" />
              </span>
            </label>
          </div>
          <div className="security-consent-item__bottom">
            <div className="security-consent-item__meta">
              <span className="security-status-text">
                Status:{" "}
                <strong>
                  {emailConsent.enabled ? "Active (Granted)" : "Withdrawn"}
                </strong>
              </span>
              <span className="security-consent-timestamp">
                <Clock aria-hidden="true" />
                <span>{emailConsentDetail(emailConsent)}</span>
              </span>
            </div>
          </div>
        </div>

        {/* Web Push Notifications */}
        <div className="security-consent-item">
          <div className="security-consent-item__top">
            <span className="security-consent-item__icon security-consent-item__icon--emerald">
              <Bell aria-hidden="true" />
            </span>
            <div className="security-consent-item__info">
              <h4>Web Push Notifications</h4>
              <p>
                Real-time browser alerts for task deadlines and study rooms.
              </p>
            </div>
            <label
              aria-label="Toggle web push notifications"
              className="security-switch"
            >
              <input
                checked={consentPush}
                disabled={busy || !pushAvailable}
                onChange={(event) =>
                  void applyConsentChange({
                    enabled: event.target.checked,
                    kind: "push",
                  })
                }
                type="checkbox"
              />
              <span className="security-switch-slider">
                <span className="security-switch-thumb" />
              </span>
            </label>
          </div>
          <div className="security-consent-item__bottom">
            <div className="security-consent-item__meta">
              <span className="security-status-text">
                Status:{" "}
                <strong>
                  {consentPush ? "Active (Granted)" : "Withdrawn"}
                </strong>
              </span>
              <span className="security-consent-timestamp">
                <Clock aria-hidden="true" />
                <span>
                  {!pushAvailable
                    ? "Not available in this deployment"
                    : consentPush
                      ? "Granted on this device"
                      : "Not granted on this device"}
                </span>
              </span>
            </div>
          </div>
        </div>

        {/* Encrypted Local Device Storage */}
        <div className="security-consent-item">
          <div className="security-consent-item__top">
            <span className="security-consent-item__icon security-consent-item__icon--purple">
              <HardDrive aria-hidden="true" />
            </span>
            <div className="security-consent-item__info">
              <h4>Encrypted Local Device Storage</h4>
              <p>Keep an encrypted copy of recent tasks on this device.</p>
            </div>
            <label
              aria-label="Toggle Encrypted Local Device Storage"
              className="security-switch"
            >
              <input
                checked={consentOffline === true}
                disabled={busy || consentOffline === null}
                onChange={(event) =>
                  void applyConsentChange({
                    enabled: event.target.checked,
                    kind: "offline",
                  })
                }
                type="checkbox"
              />
              <span className="security-switch-slider">
                <span className="security-switch-thumb" />
              </span>
            </label>
          </div>
          <div className="security-consent-item__bottom">
            <div className="security-consent-item__meta">
              <span className="security-status-text">
                Status:{" "}
                <strong>{consentOffline ? "Active (Granted)" : "Off"}</strong>
              </span>
              <span className="security-consent-timestamp">
                <Clock aria-hidden="true" />
                <span>
                  {consentOffline
                    ? "Encrypted on this device"
                    : "Turn on to create a device passcode"}
                </span>
              </span>
            </div>
          </div>
          {showPasscode && (
            <OfflineStorageControl
              onCleared={() => {
                setConsentOffline(false)
                setShowPasscode(false)
              }}
              onNotice={showOfflineNotice}
            />
          )}
        </div>
      </div>
      {feedback}
    </section>
  )
}

// Loopback addresses shown in dev/localhost — meaningless to the user
const LOOPBACK_PATTERN =
  /^(::1?|127(?:\.\d{1,3}){3}|::ffff:127(?:\.\d{1,3}){3}|(?:0000:){7}000[01]|(?:0000:){7}0000|0\.0\.0\.0|::|localhost)$/i

function isRealIp(ip: string | null): ip is string {
  return ip !== null && !LOOPBACK_PATTERN.test(ip.trim())
}

export function SignOutAllConfirmation({
  onOpenChange,
  open,
}: Readonly<{
  onOpenChange: (open: boolean) => void
  open: boolean
}>) {
  const router = useRouter()
  const offline = useOptionalOffline()

  return (
    <ConfirmationDialog
      confirmLabel="Sign out everywhere"
      description="Every signed-in device, including this one, will be signed out."
      onConfirm={async () => {
        await offline?.syncBeforeLogout().catch(() => undefined)
        const result = await signOutEverywhereAction().catch(
          (error: unknown) => {
            offline?.resumeAfterLogoutFailure()
            throw error
          },
        )
        if (result.ok) {
          await parkOfflineChanges().catch(() => {
            toast.error("Offline changes could not be locked on this device.")
          })
          notifyOtherTabs()
          router.push("/sign-in")
        } else {
          offline?.resumeAfterLogoutFailure()
          toast.error(result.error.message)
        }
      }}
      onOpenChange={onOpenChange}
      open={open}
      title="Sign out of all devices?"
      trigger={null}
      triggerLabel="Sign out all"
      variant="destructive"
    />
  )
}

export function SessionsCard({
  inProfileSheet = false,
  currentSessionId,
  initialSessions,
  onRequestSignOutAll,
}: Readonly<{
  inProfileSheet?: boolean
  currentSessionId: string | null
  initialSessions: readonly SessionView[]
  onRequestSignOutAll?: (() => void) | undefined
}>) {
  const router = useRouter()
  const offline = useOptionalOffline()
  const [sessions, setSessions] = useState(initialSessions)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [signedOutDevice, setSignedOutDevice] = useState<string | null>(null)
  const [isPending, startTransition] = useTransition()

  const refreshSessions = useCallback(async () => {
    try {
      const result = await listActiveSessionsAction()
      if (result.ok) {
        setSessions(result.data)
      }
    } catch {
      // The global session watcher owns expired-session handling. A transient
      // network failure should leave the last known device list in place.
    }
  }, [])

  useEffect(() => {
    const refresh = () => void refreshSessions()
    const refreshIfVisible = () => {
      if (document.visibilityState === "visible") refresh()
    }
    const interval = window.setInterval(
      refreshIfVisible,
      SESSION_LIST_REFRESH_INTERVAL_MS,
    )

    function onVisibilityChange() {
      refreshIfVisible()
    }

    window.addEventListener(ACTIVE_SESSIONS_CHANGED_EVENT, refresh)
    window.addEventListener("focus", refreshIfVisible)
    document.addEventListener("visibilitychange", onVisibilityChange)

    return () => {
      window.clearInterval(interval)
      window.removeEventListener(ACTIVE_SESSIONS_CHANGED_EVENT, refresh)
      window.removeEventListener("focus", refreshIfVisible)
      document.removeEventListener("visibilitychange", onVisibilityChange)
    }
  }, [refreshSessions])

  const handleRevoke = useCallback(
    (sessionId: string) => {
      const label = deviceLabel(
        sessions.find((s) => s.id === sessionId)?.userAgent ?? null,
      ).name
      // Optimistically remove the session card immediately
      setSessions((prev) => prev.filter((s) => s.id !== sessionId))
      setConfirmingId(null)
      startTransition(async () => {
        const result = await revokeSessionAction({ sessionId })
        if (result.ok && result.data.revoked) {
          setSignedOutDevice(label)
        } else if (!result.ok) {
          // Restore on failure
          toast.error(result.error.message)
          setSessions(initialSessions)
        }
      })
    },
    [initialSessions, sessions],
  )

  const confirmingSession = confirmingId
    ? (sessions.find((s) => s.id === confirmingId) ?? null)
    : null

  const otherSessions = sessions.filter((s) => s.id !== currentSessionId)
  const currentSession = sessions.find((s) => s.id === currentSessionId)

  const signOutAll = onRequestSignOutAll ? (
    <button
      type="button"
      className="pf-devices-all"
      onClick={onRequestSignOutAll}
    >
      <LogOut size={17} aria-hidden="true" />
      Sign out of all devices
    </button>
  ) : (
    <ConfirmationDialog
      confirmLabel="Sign out everywhere"
      description="Every signed-in device, including this one, will be signed out."
      onConfirm={async () => {
        await offline?.syncBeforeLogout().catch(() => undefined)
        const result = await signOutEverywhereAction().catch(
          (error: unknown) => {
            offline?.resumeAfterLogoutFailure()
            throw error
          },
        )
        if (result.ok) {
          await parkOfflineChanges().catch(() => {
            toast.error("Offline changes could not be locked on this device.")
          })
          notifyOtherTabs()
          router.push("/sign-in")
        } else {
          offline?.resumeAfterLogoutFailure()
          toast.error(result.error.message)
        }
      }}
      title="Sign out of all devices?"
      triggerLabel="Sign out all"
      trigger={
        inProfileSheet ? (
          <button type="button" className="pf-devices-all">
            <LogOut size={17} aria-hidden="true" />
            Sign out of all devices
          </button>
        ) : undefined
      }
      variant="destructive"
    />
  )
  return (
    <section aria-labelledby="sessions-heading" className="security-sessions">
      {inProfileSheet ? (
        <h3
          id="sessions-heading"
          className="pf-devices-count"
          aria-live="polite"
        >
          {sessions.length} active{" "}
          {sessions.length === 1 ? "session" : "sessions"}
        </h3>
      ) : (
        <div className="security-card-heading">
          <span className="security-card-heading__icon">
            <MonitorSmartphone aria-hidden="true" />
          </span>
          <div>
            <div className="security-card-heading__title sr-only">
              <h3 id="sessions-heading">Active sessions</h3>
              <span>{sessions.length}</span>
            </div>
            <p>Devices currently signed in to your account.</p>
          </div>
          <div className="security-card-heading__action">{signOutAll}</div>
        </div>
      )}
      {sessions.length === 0 ? (
        <p className="security-sessions__empty">No active sessions found.</p>
      ) : (
        <ul className="security-session-list">
          {/* Current session always first */}
          {currentSession ? (
            <SessionItem
              isCurrent
              isPending={isPending}
              key={currentSession.id}
              onRequestConfirm={setConfirmingId}
              session={currentSession}
            />
          ) : null}

          {/* Other sessions */}
          {otherSessions.map((session) => (
            <SessionItem
              isCurrent={false}
              isPending={isPending}
              key={session.id}
              onRequestConfirm={setConfirmingId}
              session={session}
            />
          ))}
        </ul>
      )}
      {inProfileSheet && sessions.length > 0 ? signOutAll : null}
      {confirmingSession ? (
        <RevokeSessionModal
          deviceName={deviceLabel(confirmingSession.userAgent).name}
          isPending={isPending}
          onCancel={() => setConfirmingId(null)}
          onConfirm={() => handleRevoke(confirmingSession.id)}
        />
      ) : null}
      {signedOutDevice ? (
        <SessionSignedOutPopup
          deviceName={signedOutDevice}
          onDismiss={() => {
            setSignedOutDevice(null)
            router.refresh()
          }}
        />
      ) : null}
    </section>
  )
}

// ─── SessionItem ───────────────────────────────────────────────────────────────

function SessionItem({
  isCurrent,
  isPending,
  onRequestConfirm,
  session,
}: Readonly<{
  isCurrent: boolean
  isPending: boolean
  onRequestConfirm: (id: string) => void
  session: SessionView
}>) {
  const { kind, name } = deviceLabel(session.userAgent)

  const DeviceIcon =
    kind === "mobile" ? Smartphone : kind === "tablet" ? Tablet : Monitor

  return (
    <li className="security-session" data-current={isCurrent || undefined}>
      {/* Device icon pill */}
      <span className="security-session__device" aria-hidden="true">
        <DeviceIcon />
        {isCurrent && (
          <span className="security-session__pulse" aria-hidden="true" />
        )}
      </span>

      {/* Session details */}
      <div className="security-session__copy">
        <div className="security-session__title-row">
          <strong title={session.userAgent ?? undefined}>{name}</strong>
          {isCurrent ? (
            <span className="security-session__current">This device</span>
          ) : (
            <span className="security-session__other-badge">Other</span>
          )}
        </div>

        <div className="security-session__meta-row">
          <span className="security-session__meta-item">
            <Clock aria-hidden="true" />
            Signed in {timeAgo(session.createdAt)}
          </span>
        </div>

        {isRealIp(session.ipAddress) ? (
          <span className="security-session__ip">
            <Globe aria-hidden="true" />
            {session.ipAddress}
          </span>
        ) : null}
      </div>

      {/* Sign out action — only for other sessions */}
      {!isCurrent ? (
        <div className="security-session__action">
          <Button
            className="security-session__signout"
            disabled={isPending}
            onClick={() => onRequestConfirm(session.id)}
            size="sm"
            type="button"
            variant="outline"
          >
            <LogOut aria-hidden="true" />
            Sign out
          </Button>
        </div>
      ) : null}
    </li>
  )
}

// ─── RevokeSessionModal ─────────────────────────────────────────────────────────

function RevokeSessionModal({
  deviceName,
  isPending,
  onCancel,
  onConfirm,
}: Readonly<{
  deviceName: string
  isPending: boolean
  onCancel: () => void
  onConfirm: () => void
}>) {
  useEffect(() => {
    const viewport = document.getElementById("app-device-viewport")
    viewport?.classList.add("has-modal-open")

    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onCancel()
    }
    document.addEventListener("keydown", closeOnEscape)

    return () => {
      viewport?.classList.remove("has-modal-open")
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [onCancel])

  const portalContainer =
    document.getElementById("app-device-viewport") ?? document.body

  return createPortal(
    <div
      aria-labelledby="revoke-session-dialog-title"
      aria-modal="true"
      className="revoke-session-modal__overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel()
      }}
      role="dialog"
    >
      <div className="revoke-session-modal">
        <div className="revoke-session-modal__visual" aria-hidden="true">
          <span className="revoke-session-modal__icon">
            <LogOut />
          </span>
        </div>

        <div className="revoke-session-modal__copy">
          <p className="revoke-session-modal__eyebrow">Remote sign-out</p>
          <h3
            className="revoke-session-modal__title"
            id="revoke-session-dialog-title"
          >
            Sign out this device?
          </h3>
          <p className="revoke-session-modal__device">
            <strong>{deviceName}</strong> will be signed out of your account
            immediately.
          </p>
        </div>

        <div className="revoke-session-modal__actions">
          <Button
            disabled={isPending}
            onClick={onCancel}
            type="button"
            variant="outline"
          >
            Cancel
          </Button>
          <Button
            disabled={isPending}
            onClick={onConfirm}
            type="button"
            variant="destructive"
          >
            <LogOut aria-hidden="true" />
            {isPending ? "Signing out…" : "Sign out device"}
          </Button>
        </div>
      </div>
    </div>,
    portalContainer,
  )
}

function DataLabel({
  icon: Icon,
  title,
  detail,
  tone = "blue",
}: {
  icon: typeof Mail
  title: string
  detail: string
  tone?: "blue" | "mint" | "amber" | "red"
}) {
  return (
    <>
      <span className="pf-row__icon" data-tone={tone}>
        <Icon aria-hidden="true" />
      </span>
      <span className="pf-row__copy">
        <strong>{title}</strong>
        <small>{detail}</small>
      </span>
    </>
  )
}
export function DataCard({ compact = false }: { compact?: boolean }) {
  if (compact)
    return (
      <AccountExportDialog
        trigger={
          <button type="button" className="pf-row">
            <DataLabel
              icon={Download}
              title="Download my data"
              detail="JSON archive and optional PDF summary."
            />
            <ChevronRight aria-hidden="true" className="pf-chevron" />
          </button>
        }
      />
    )
  return (
    <section aria-labelledby="export-heading" className="security-action-card">
      <span className="security-action-card__icon" data-tone="blue">
        <Download aria-hidden="true" />
      </span>
      <div className="security-action-card__copy">
        <h3 id="export-heading">Export your data</h3>
        <p>Download a copy of your tasks, sessions and account details.</p>
      </div>
      <AccountExportDialog />
    </section>
  )
}

export function ResetAccountDataCard({
  compact = false,
}: {
  compact?: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const handleReset = useCallback(async () => {
    await clearPrivateOfflineData().catch(() => undefined)
    toast.success("Fresh start complete. Your account is ready.")
    router.replace("/today")
  }, [router])

  return (
    <>
      {compact ? (
        <button
          className="pf-row"
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          <DataLabel
            icon={RotateCcw}
            tone="amber"
            title="Reset tasks & progress"
            detail="Clear tasks and history. Keep your account."
          />
          <ChevronRight aria-hidden="true" className="pf-chevron" />
        </button>
      ) : (
        <section
          aria-labelledby="reset-data-heading"
          className="security-action-card security-action-card--reset"
        >
          <span className="security-action-card__icon" data-tone="amber">
            <RotateCcw aria-hidden="true" />
          </span>
          <div className="security-action-card__copy">
            <h3 id="reset-data-heading">Reset tasks &amp; progress</h3>
            <p>
              Clear all tasks, lists, reminders and XP. Your account and sign-in
              stay.
            </p>
          </div>
          <Button
            className="security-action-card__button"
            onClick={() => setOpen(true)}
            type="button"
            variant="outline"
          >
            <RotateCcw aria-hidden="true" />
            Reset my data
          </Button>
        </section>
      )}
      {open ? (
        <ResetAccountDataDialog
          onClose={() => setOpen(false)}
          onReset={handleReset}
        />
      ) : null}
    </>
  )
}

export function ResetAccountDataDialog({
  onClose,
  onReset,
}: Readonly<{
  onClose: () => void
  onReset: () => Promise<void> | void
}>) {
  const [state, action, pending] = useActionState(resetAccountDataAction, null)
  const [confirmation, setConfirmation] = useState("")
  const confirmed = confirmation.trim().toUpperCase() === "RESET"

  useEffect(() => {
    if (state?.ok) void onReset()
  }, [onReset, state])

  useEffect(() => {
    const viewport = document.getElementById("app-device-viewport")
    viewport?.classList.add("has-modal-open")

    const closeOnEscape = (event: KeyboardEvent) => {
      if (!pending && event.key === "Escape") onClose()
    }
    document.addEventListener("keydown", closeOnEscape)

    return () => {
      viewport?.classList.remove("has-modal-open")
      document.removeEventListener("keydown", closeOnEscape)
    }
  }, [onClose, pending])

  const portalContainer =
    document.getElementById("app-device-viewport") ?? document.body

  return createPortal(
    <div
      aria-labelledby="reset-account-data-dialog-title"
      aria-modal="true"
      className={resetSheetStyles.overlay}
      onMouseDown={(event) => {
        if (!pending && event.target === event.currentTarget) onClose()
      }}
      role="dialog"
    >
      <div className={resetSheetStyles.sheet}>
        <div aria-hidden="true" className={resetSheetStyles.grip} />
        <header className={resetSheetStyles.head}>
          <h3
            className={resetSheetStyles.title}
            id="reset-account-data-dialog-title"
          >
            Reset tasks and progress?
          </h3>
          <button
            aria-label="Close"
            autoFocus
            className={resetSheetStyles.close}
            disabled={pending}
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </header>
        <div className={resetSheetStyles.body}>
          <div className={resetSheetStyles.card}>
            <span aria-hidden="true" className={resetSheetStyles.icon}>
              <RotateCcw />
            </span>
            <div className={resetSheetStyles.copy}>
              <span className={resetSheetStyles.copyTitle}>
                What will be deleted
              </span>
              <p className={resetSheetStyles.description}>
                This permanently clears your personal tasks, reminders, focus
                history, attachments, study rooms, and points.
              </p>
              <p className={resetSheetStyles.description}>
                Your account and settings stay intact.
              </p>
            </div>
          </div>
          <form action={action} className={resetSheetStyles.form}>
            <div className={resetSheetStyles.field}>
              <div className={resetSheetStyles.fieldHead}>
                <Label htmlFor="reset-account-data-confirm">
                  Type <strong>RESET</strong> to confirm
                </Label>
              </div>
              <input
                autoComplete="off"
                className={resetSheetStyles.input}
                disabled={pending}
                id="reset-account-data-confirm"
                name="confirmation"
                onChange={(event) => setConfirmation(event.target.value)}
                placeholder="RESET"
                required
                type="text"
                value={confirmation}
              />
              {state && !state.ok ? (
                <p className={resetSheetStyles.error} role="alert">
                  <AlertCircle aria-hidden="true" />
                  <span>
                    {state.error.fieldErrors?.confirmation?.[0] ??
                      state.error.message}
                  </span>
                </p>
              ) : null}
            </div>
            <div className={resetSheetStyles.actions}>
              <button
                className={resetSheetStyles.cancel}
                disabled={pending}
                onClick={onClose}
                type="button"
              >
                Cancel
              </button>
              <MutationSubmitButton
                className={resetSheetStyles.submit}
                disabled={pending || !confirmed}
                idleLabel="Reset tasks & progress"
                pendingLabel="Resetting data"
              />
            </div>
          </form>
        </div>
      </div>
    </div>,
    portalContainer,
  )
}

export function DeleteAccountCard({
  compact = false,
  hasPassword = true,
}: Readonly<{
  compact?: boolean
  hasPassword?: boolean
}>) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  // router.replace keeps the deleted-account landing out of history so
  // pressing Back doesn't attempt to revisit the now-gone /profile page.
  const handleDeleted = useCallback(async () => {
    await clearPrivateOfflineData().catch(() => {
      toast.error("Offline data could not be cleared on this device.")
    })
    router.replace("/sign-out?reason=deleted")
  }, [router])

  return (
    <>
      {compact ? (
        <button
          className="pf-row"
          type="button"
          aria-haspopup="dialog"
          onClick={() => setOpen(true)}
        >
          <DataLabel
            icon={Trash2}
            tone="red"
            title="Delete account"
            detail="Permanently erase your account and data."
          />
          <ChevronRight aria-hidden="true" className="pf-chevron" />
        </button>
      ) : (
        <section
          aria-labelledby="danger-heading"
          className="security-action-card security-action-card--danger"
        >
          <span className="security-action-card__icon" data-tone="red">
            <Trash2 aria-hidden="true" />
          </span>
          <div className="security-action-card__copy">
            <h3 id="danger-heading">Delete account</h3>
            <p>
              Permanently erase your account and everything in it. This can’t be
              undone.
            </p>
          </div>
          <Button
            className="security-action-card__button"
            onClick={() => setOpen(true)}
            type="button"
            variant="destructive"
          >
            <Trash2 aria-hidden="true" />
            Delete my account
          </Button>
        </section>
      )}
      {open ? (
        <DeleteAccountDialog
          hasPassword={hasPassword}
          onClose={() => setOpen(false)}
          onDeleted={handleDeleted}
        />
      ) : null}
    </>
  )
}

export function DeleteAccountDialog({
  hasPassword = true,
  onClose,
  onDeleted,
}: Readonly<{
  hasPassword?: boolean
  onClose: () => void
  onDeleted: () => Promise<void> | void
}>) {
  // Session invalidation can unmount the dialog before its effects run.
  const [state, action, pending] = useActionState(
    async (previous: DeleteAccountState, form: FormData) => {
      const result = await deleteAccountAction(previous, form)
      if (result?.ok) await onDeleted()
      return result
    },
    null,
  )

  useEffect(() => {
    const viewport = document.getElementById("app-device-viewport")
    viewport?.classList.add("has-modal-open")

    return () => {
      viewport?.classList.remove("has-modal-open")
    }
  }, [])

  const portalContainer =
    document.getElementById("app-device-viewport") ?? document.body

  return createPortal(
    <DeleteAccountDialogInner
      hasPassword={hasPassword}
      onClose={onClose}
      state={state}
      pending={pending}
      action={action}
    />,
    portalContainer,
  )
}

function DeleteAccountDialogInner({
  pending,
  hasPassword,
  onClose,
  state,
  action,
}: Readonly<{
  hasPassword: boolean
  onClose: () => void
  pending: boolean
  state: DeleteAccountState
  action: (formData: FormData) => void
}>) {
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [confirmation, setConfirmation] = useState("")
  const confirmed = hasPassword
    ? password.length > 0
    : confirmation.trim().toUpperCase() === "DELETE"

  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      // Block Escape while the deletion request is in-flight.
      if (!pending && event.key === "Escape") onClose()
    }
    document.addEventListener("keydown", closeOnEscape)
    return () => document.removeEventListener("keydown", closeOnEscape)
  }, [onClose, pending])

  return (
    <div
      aria-labelledby="delete-account-dialog-title"
      aria-modal="true"
      className={resetSheetStyles.overlay}
      onMouseDown={(event) => {
        // Prevent dismissing while the deletion is in-flight.
        if (!pending && event.target === event.currentTarget) onClose()
      }}
      role="dialog"
    >
      <div className={resetSheetStyles.sheet} data-tone="danger">
        <div aria-hidden="true" className={resetSheetStyles.grip} />
        <header className={resetSheetStyles.head}>
          <h3
            className={resetSheetStyles.title}
            id="delete-account-dialog-title"
          >
            Delete your account?
          </h3>
          <button
            aria-label="Close"
            autoFocus
            className={resetSheetStyles.close}
            disabled={pending}
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </header>
        <div className={resetSheetStyles.body}>
          <div className={resetSheetStyles.card}>
            <span aria-hidden="true" className={resetSheetStyles.icon}>
              <Trash2 />
            </span>
            <div className={resetSheetStyles.copy}>
              <span className={resetSheetStyles.copyTitle}>
                Permanent deletion
              </span>
              <p className={resetSheetStyles.description}>
                Your account and workspaces you own will be deleted, including
                their tasks and files. You’ll lose access to workspaces you
                belong to. This can’t be undone.
              </p>
            </div>
          </div>
          <form action={action} className={resetSheetStyles.form}>
            <div className={resetSheetStyles.field}>
              {hasPassword ? (
                <>
                  <div className={resetSheetStyles.fieldHead}>
                    <Label htmlFor="delete-account-password">Password</Label>
                  </div>
                  <div className={resetSheetStyles.inputWrap}>
                    <input
                      autoComplete="current-password"
                      className={`${resetSheetStyles.input} ${resetSheetStyles.inputPassword}`}
                      disabled={pending}
                      id="delete-account-password"
                      name="password"
                      onChange={(event) => setPassword(event.target.value)}
                      placeholder="Enter your password"
                      required
                      type={showPassword ? "text" : "password"}
                      value={password}
                    />
                    <button
                      aria-label={
                        showPassword ? "Hide password" : "Show password"
                      }
                      className={resetSheetStyles.revealBtn}
                      disabled={pending}
                      onClick={() => setShowPassword((value) => !value)}
                      type="button"
                    >
                      {showPassword ? (
                        <EyeOff aria-hidden="true" />
                      ) : (
                        <Eye aria-hidden="true" />
                      )}
                    </button>
                  </div>
                  {state && !state.ok ? (
                    <p className={resetSheetStyles.error} role="alert">
                      <AlertCircle aria-hidden="true" />
                      <span>
                        {state.error.fieldErrors?.password?.[0] ??
                          state.error.message}
                      </span>
                    </p>
                  ) : null}
                </>
              ) : (
                <>
                  <div className={resetSheetStyles.fieldHead}>
                    <Label htmlFor="delete-account-confirm">
                      Type <strong>DELETE</strong> to confirm
                    </Label>
                  </div>
                  <input
                    autoComplete="off"
                    className={resetSheetStyles.input}
                    disabled={pending}
                    id="delete-account-confirm"
                    name="confirmation"
                    onChange={(event) => setConfirmation(event.target.value)}
                    placeholder="DELETE"
                    required
                    type="text"
                    value={confirmation}
                  />
                  {state && !state.ok ? (
                    <p className={resetSheetStyles.error} role="alert">
                      <AlertCircle aria-hidden="true" />
                      <span>
                        {state.error.fieldErrors?.confirmation?.[0] ??
                          state.error.message}
                      </span>
                    </p>
                  ) : null}
                </>
              )}
            </div>
            <div className={resetSheetStyles.actions}>
              <button
                className={resetSheetStyles.cancel}
                disabled={pending}
                onClick={onClose}
                type="button"
              >
                Cancel
              </button>
              <MutationSubmitButton
                className={resetSheetStyles.submit}
                disabled={pending || !confirmed}
                idleLabel="Delete account permanently"
                pendingLabel="Deleting account"
              />
            </div>
          </form>
        </div>
      </div>
    </div>
  )
}

// ─── SessionSignedOutPopup ─────────────────────────────────────────────────────

function SessionSignedOutPopup({
  deviceName,
  onDismiss,
}: Readonly<{
  deviceName: string
  onDismiss: () => void
}>) {
  useEffect(() => {
    const timeout = window.setTimeout(onDismiss, 4_000)
    return () => window.clearTimeout(timeout)
  }, [onDismiss])

  useEffect(() => {
    function closeOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape") onDismiss()
    }
    window.addEventListener("keydown", closeOnEscape)
    return () => window.removeEventListener("keydown", closeOnEscape)
  }, [onDismiss])

  const portalContainer =
    document.getElementById("app-device-viewport") ?? document.body

  return createPortal(
    <div className="session-signout-popup__stage" onClick={onDismiss}>
      <div
        aria-labelledby="session-signout-popup-title"
        aria-live="polite"
        aria-modal="true"
        className="session-signout-popup"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
      >
        <div aria-hidden="true" className="session-signout-popup__visual">
          <span className="session-signout-popup__ring session-signout-popup__ring--outer" />
          <span className="session-signout-popup__ring session-signout-popup__ring--inner" />
          <span className="session-signout-popup__icon">
            <LogOut />
          </span>
        </div>

        <div className="session-signout-popup__copy">
          <span>Done</span>
          <h2 id="session-signout-popup-title">Device signed out</h2>
          <p>
            <strong>{deviceName}</strong> has been signed out of your account.
          </p>
        </div>

        <span aria-hidden="true" className="session-signout-popup__timer" />
      </div>
    </div>,
    portalContainer,
  )
}
