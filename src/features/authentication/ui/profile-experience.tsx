"use client"

import {
  PwaInstallCard,
  useShowInstall,
} from "@/features/offline/components/pwa-install-card"
import Image from "next/image"
import {
  useCallback,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import type { Route } from "next"
import Link from "next/link"
import { usePathname, useRouter } from "next/navigation"
import {
  Bell,
  ChevronRight,
  Cookie,
  FileText,
  Globe,
  Info,
  LogOut,
  MessageCircleMore,
  MessageSquareWarning,
  MonitorSmartphone,
  Moon,
  Sun,
  SunMoon,
  Check,
  Pencil,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react"

import "@/app/styles/profile-redesign.css"
import "@/app/styles/timezone.css"
import "@/app/styles/notification-sheet.css"
import { appearances } from "@/components/system/appearance"
import { useAppearance } from "@/components/system/appearance-provider"
import { ProfileHeading } from "./profile-heading"
import { PushNotificationControl } from "@/features/reminders/components/push-notification-control"
import { modernTimezone } from "@/features/reminders/domain/timezone"
import { TimezoneSettings } from "@/features/reminders/components/timezone-settings"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import type { SessionView } from "@/features/authentication/application/account-security-actions"
import { AccountSettingsForms } from "@/features/authentication/ui/account-settings-forms"
import { ProfilePhotoEditor } from "@/features/authentication/ui/profile-photo-editor"
import {
  ProfileUpdatePopup,
  type ProfileUpdateKind,
} from "@/features/authentication/ui/profile-update-popup"
import { SessionsCard } from "@/features/authentication/ui/security-data-panel"
import { useLogout } from "@/features/offline/components/offline-logout-button"
import { useCookieConsent } from "@/features/privacy/ui/cookie-consent-provider"
import type { EmailReminderConsent } from "@/features/reminders/application/actions"

type ProfileExperienceProps = Readonly<{
  currentSessionId: string | null
  email: string
  /** Kept for the Data & consent page, which has the switches. */
  emailReminderConsent?: EmailReminderConsent
  hasPassword?: boolean
  initialSessions: readonly SessionView[]
  joined: string
  name: string
  photoUrl?: string | null
  role?: string
  pushPublicKey?: string | null
  /** The user's time zone, shown on its row. */
  timezone?: string
  timezoneManual: boolean
  settingsVersion: number
  workspaceName?: string
}>

const whitespacePattern = /\s+/u
const legacyDemoNamePattern = /^\s*demo\s+hunter\s*$/iu

function initials(name: string): string {
  return name
    .split(whitespacePattern)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase()
}

/** "Asia/Kolkata" → "Kolkata": the place, as people say it. */
function placeOf(timezone: string): string {
  return (timezone.split("/").pop() ?? timezone).replaceAll("_", " ")
}

/**
 * Profile as a short settings list: you at the top (tap to edit, photo on
 * the avatar), then Preferences, Privacy & security and Help, each row
 * opening what it names, and Sign out last.
 */
export function ProfileExperience({
  currentSessionId,
  email,
  initialSessions,
  joined,
  name,
  photoUrl: initialPhotoUrl = null,
  timezone = "UTC",
  pushPublicKey = null,
  timezoneManual,
  settingsVersion,
}: ProfileExperienceProps) {
  const appearance = useAppearance()
  const showInstall = useShowInstall()
  const router = useRouter()
  const pathname = usePathname()
  const deepLink =
    pathname === "/profile/timezone"
      ? "timezone"
      : pathname === "/profile/notifications"
        ? "notifications"
        : null
  const [sheet, setSheet] = useState<
    | "appearance"
    | "devices"
    | "edit"
    | "timezone"
    | "notifications"
    | "install"
    | null
  >(deepLink)
  function closePreference() {
    setSheet(null)
    if (deepLink) router.replace("/profile", { scroll: false })
  }
  const [photoUrl, setPhotoUrl] = useState(initialPhotoUrl)
  const [updateNotice, setUpdateNotice] = useState<ProfileUpdateKind | null>(
    null,
  )
  const displayName = legacyDemoNamePattern.test(name) ? "Demo User" : name
  const sessionCount = Math.max(initialSessions.length, 1)
  const sessionLabel = `${sessionCount} active ${sessionCount === 1 ? "session" : "sessions"}`
  const dismissUpdate = useCallback(() => {
    setUpdateNotice(null)
    router.refresh()
  }, [router])
  const { consent, openPreferences } = useCookieConsent()
  const { logout, pending: loggingOut } = useLogout()

  return (
    <div className="pf">
      <ProfileHeading />

      <section aria-label="You" className="pf-card pf-me">
        <span className="pf-me__avatar">
          <span className="pf-me__photo">
            {photoUrl ? (
              <Image
                alt={`${displayName}'s profile photo`}
                height={66}
                src={photoUrl}
                unoptimized
                width={66}
              />
            ) : (
              initials(displayName)
            )}
          </span>
          <ProfilePhotoEditor
            currentPhotoUrl={photoUrl}
            name={displayName}
            onUpdated={setPhotoUrl}
          />
        </span>
        <button
          aria-haspopup="dialog"
          aria-label={`Edit profile: ${displayName}, ${email}`}
          className="pf-me__open"
          onClick={() => setSheet("edit")}
          type="button"
        >
          <span className="pf-me__copy">
            <strong>{displayName}</strong>
            <span className="pf-me__email">
              <span>{email}</span>
              <VerifiedTick />
            </span>
            <small>Member since {joined}</small>
          </span>
          <span className="pf-edit" aria-hidden="true">
            <Pencil size={15} />
          </span>
        </button>
      </section>

      <Group title="Preferences">
        <Row
          icon={<SunMoon />}
          title="Appearance"
          value={appearanceOptions[appearance.preference].label}
          onClick={() => setSheet("appearance")}
        />
        <Row
          onClick={() => setSheet("timezone")}
          icon={<Globe />}
          title="Time zone"
          value={placeOf(modernTimezone(timezone))}
        />
        <Row
          onClick={() => setSheet("notifications")}
          icon={<Bell />}
          sub="Task reminders and alerts"
          title="Notifications"
        />
        {showInstall && (
          <Row
            onClick={() => setSheet("install")}
            icon={<Smartphone />}
            sub="Get quick access on this device"
            title="Install the app"
          />
        )}
      </Group>

      <Group title="Privacy & security" tone="mint">
        <Row
          icon={<MonitorSmartphone />}
          onClick={() => setSheet("devices")}
          title="Devices"
          value={sessionLabel}
        />
        <Row
          href="/profile/data"
          icon={<ShieldCheck />}
          title="Data & consent"
        />
        <Row
          icon={<Cookie />}
          onClick={openPreferences}
          title="Cookie preferences"
          value={
            consent === "preferences"
              ? "Allowed"
              : consent === "essential"
                ? "Essential"
                : undefined
          }
        />
      </Group>

      <Group title="Help" tone="lavender">
        <Row
          href="/profile/report"
          icon={<MessageSquareWarning />}
          title="Report a problem"
        />
        <Row href="/contact" icon={<MessageCircleMore />} title="Contact us" />
        <Row href="/about" icon={<Info />} title="About Traketo" />
        <Row href="/privacy" icon={<ShieldCheck />} title="Privacy" />
        <Row href="/terms" icon={<FileText />} title="Terms of Service" />
      </Group>

      <button
        className="pf-card pf-signout"
        disabled={loggingOut}
        onClick={logout}
        type="button"
      >
        <LogOut aria-hidden="true" />
        {loggingOut ? "Signing out…" : "Sign out"}
      </button>
      <p className="pf-foot">Traketo · Private to you</p>

      <ProfileSheet
        title="Appearance"
        description="System follows your device’s light or dark setting."
        open={sheet === "appearance"}
        onClose={closePreference}
      >
        <div
          className="appearance-options"
          role="group"
          aria-label="Color scheme"
        >
          {appearances.map((value) => {
            const { label, Icon } = appearanceOptions[value]
            const selected = appearance.preference === value
            return (
              <button
                key={value}
                type="button"
                aria-pressed={selected}
                data-mode={value}
                onClick={(event) =>
                  appearance.select(value, event.currentTarget)
                }
              >
                <span className="appearance-preview" aria-hidden="true">
                  <HomeThumbnail dark={value === "dark"} />
                  {value === "system" && <HomeThumbnail dark />}
                  {selected && (
                    <span className="appearance-check">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  )}
                </span>
                <span className="appearance-label">
                  <Icon aria-hidden="true" size={15} />
                  {label}
                </span>
              </button>
            )
          })}
        </div>
        {consent !== "preferences" ? (
          <p className="appearance-info">
            To save this choice on this device, allow optional preferences in
            Cookie preferences.
          </p>
        ) : appearance.temporary ? (
          <p role="status" className="appearance-info">
            This browser could only apply your choice for this visit.
          </p>
        ) : null}
      </ProfileSheet>
      <ProfileSheet
        title="Install the app"
        hiddenDescription="Add Traketo to this device."
        open={showInstall && sheet === "install"}
        onClose={() => setSheet(null)}
      >
        <PwaInstallCard onClose={() => setSheet(null)} />
      </ProfileSheet>
      <ProfileSheet
        title="Notifications"
        open={sheet === "notifications"}
        onClose={closePreference}
        hiddenDescription="Manage reminder alerts for this browser."
      >
        <PushNotificationControl publicKey={pushPublicKey} />
      </ProfileSheet>
      <ProfileSheet
        hiddenDescription="Choose a time zone or follow your device."
        title="Time zone"
        open={sheet === "timezone"}
        onClose={closePreference}
      >
        <TimezoneSettings
          key={settingsVersion}
          manual={timezoneManual}
          timezone={timezone}
          version={settingsVersion}
          onSaved={closePreference}
        />
      </ProfileSheet>
      <ProfileSheet
        description="Update your name or sign-in email."
        onClose={() => setSheet(null)}
        open={sheet === "edit"}
        title="Edit profile"
      >
        <AccountSettingsForms
          email={email}
          name={displayName}
          onUpdated={(kind) => {
            setSheet(null)
            setUpdateNotice(kind)
          }}
        />
      </ProfileSheet>

      <ProfileSheet
        hiddenDescription="Review the devices signed in to your account."
        onClose={() => setSheet(null)}
        open={sheet === "devices"}
        title="Devices"
      >
        <SessionsCard
          inProfileSheet
          currentSessionId={currentSessionId}
          initialSessions={initialSessions}
        />
      </ProfileSheet>

      {updateNotice ? (
        <ProfileUpdatePopup kind={updateNotice} onDismiss={dismissUpdate} />
      ) : null}
    </div>
  )
}

function Group({
  children,
  title,
  tone,
}: Readonly<{
  children: ReactNode
  title: string
  tone?: "mint" | "lavender"
}>) {
  return (
    <section aria-label={title} className="pf-group" data-tone={tone}>
      <h2>{title}</h2>
      <ul className="pf-card pf-list">{children}</ul>
    </section>
  )
}

function HomeThumbnail({ dark }: { dark: boolean }) {
  return (
    <span className="appearance-mini" data-dark={dark}>
      <span className="appearance-mini__header" />
      <span className="appearance-mini__week" />
      <span className="appearance-mini__progress" />
      <span className="appearance-mini__task" />
      <span className="appearance-mini__task" />
    </span>
  )
}

const appearanceOptions = {
  system: { label: "System", Icon: MonitorSmartphone },
  light: { label: "Light", Icon: Sun },
  dark: { label: "Dark", Icon: Moon },
}

function RowInner({
  icon,
  sub,
  title,
  value,
}: Readonly<{
  icon: ReactNode
  sub?: string | undefined
  title: string
  value?: string | undefined
}>) {
  return (
    <>
      <span aria-hidden="true" className="pf-row__icon">
        {icon}
      </span>
      <span className="pf-row__copy">
        <strong>{title}</strong>
        {sub ? <small>{sub}</small> : null}
      </span>
      {value ? <span className="pf-row__value">{value}</span> : null}
      <ChevronRight aria-hidden="true" className="pf-chevron" />
    </>
  )
}

function Row({
  href,
  onClick,
  ...inner
}: Readonly<{
  href?: string
  icon: ReactNode
  onClick?: () => void
  sub?: string
  title: string
  value?: string | undefined
}>) {
  return (
    <li>
      {href ? (
        <Link className="pf-row" href={href as Route}>
          <RowInner {...inner} />
        </Link>
      ) : (
        <button
          aria-haspopup="dialog"
          aria-label={inner.value ? `${inner.title} ${inner.value}` : undefined}
          className="pf-row"
          onClick={onClick}
          type="button"
        >
          <RowInner {...inner} />
        </button>
      )}
    </li>
  )
}

// A deep link can open a portal on the first render. Keep the server and
// hydration snapshots identical until the device frame exists.
function subscribeToMount() {
  return () => undefined
}
function isClient() {
  return true
}
function isServerSnapshot() {
  return false
}

/** A sheet from the bottom, as New task's: grip, title, close. */
function ProfileSheet({
  children,
  description,
  hiddenDescription,
  onClose,
  open,
  title,
}: Readonly<{
  children: ReactNode
  hiddenDescription?: string
  description?: string
  onClose: () => void
  open: boolean
  title: string
}>) {
  const mounted = useSyncExternalStore(
    subscribeToMount,
    isClient,
    isServerSnapshot,
  )
  if (!mounted || !open) return null
  return (
    <Dialog onOpenChange={(next) => (next ? null : onClose())} open={open}>
      <DialogContent
        className="pf-sheet"
        overlayClassName="pf-sheet__overlay"
        portalContainer={document.getElementById("app-device-viewport")}
      >
        <span aria-hidden="true" className="pf-sheet__grip" />
        <div className="pf-sheet__head">
          <div>
            <DialogTitle className="pf-sheet__title">{title}</DialogTitle>
            <DialogDescription
              className={description ? "pf-sheet__description" : "sr-only"}
            >
              {description ?? hiddenDescription}
            </DialogDescription>
          </div>
          <button
            aria-label="Close"
            className="pf-sheet__close"
            onClick={onClose}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="pf-sheet__body">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

function VerifiedTick() {
  return (
    <svg
      aria-label="Verified email"
      className="pf-tick"
      role="img"
      viewBox="0 0 24 24"
    >
      <circle cx="12" cy="12" r="11" fill="currentColor" />
      <path
        d="m7.5 12.5 3 3 6-6.5"
        fill="none"
        stroke="#fff"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.6"
      />
    </svg>
  )
}
