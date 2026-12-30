"use client"

import {
  useCallback,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react"
import Link from "next/link"
import {
  ArrowLeft,
  Cookie,
  ChevronRight,
  ShieldCheck,
  SlidersHorizontal,
  X,
} from "lucide-react"
import { Dialog } from "radix-ui"

import { saveCookieConsentAction } from "@/features/privacy/application/cookie-consent-actions"
import {
  clearOptionalBrowserStorage,
  cookieConsentChangedEvent,
  readCookieConsent,
} from "@/features/privacy/client/optional-browser-storage"
import type { CookieConsent } from "@/features/privacy/domain/cookie-consent"

type CookieConsentContextValue = Readonly<{
  consent: CookieConsent | null
  openPreferences: () => void
  preferenceStorageAllowed: boolean
  /** Hides the automatic banner while a screen shows its own notice. */
  registerInlineNotice: () => () => void
}>

const CookieConsentContext = createContext<CookieConsentContextValue | null>(
  null,
)

function subscribeToCookieConsent(onChange: () => void) {
  window.addEventListener(cookieConsentChangedEvent, onChange)
  return () => window.removeEventListener(cookieConsentChangedEvent, onChange)
}

function noServerCookieConsent() {
  return null
}

const defaultCookieConsentContextValue: CookieConsentContextValue = {
  consent: null,
  openPreferences: () => {},
  preferenceStorageAllowed: false,
  registerInlineNotice: () => () => {},
}

export function useCookieConsent(): CookieConsentContextValue {
  const value = useContext(CookieConsentContext)
  return value ?? defaultCookieConsentContextValue
}

/**
 * For screens that explain cookies in their own layout (for example the
 * sign-in sheet): while the calling component is mounted, the automatic
 * banner stays closed so it cannot cover the screen's buttons. Choosing
 * settings still opens the full preferences dialog.
 */
export function useInlineCookieNotice() {
  const { registerInlineNotice } = useCookieConsent()
  useEffect(() => registerInlineNotice(), [registerInlineNotice])
}

export function CookieConsentProvider({
  children,
  initialConsent = null,
}: Readonly<{
  children: ReactNode
  initialConsent?: CookieConsent | null
}>) {
  const browserConsent = useSyncExternalStore(
    subscribeToCookieConsent,
    readCookieConsent,
    noServerCookieConsent,
  )
  const consent = browserConsent ?? initialConsent
  const returnFocus = useRef<HTMLElement | null>(null)

  // explicitOpen: null = default (only open for new visitors, i.e., consent === null),
  // true = explicitly opened (e.g. settings button), false = explicitly closed/dismissed.
  const [explicitOpen, setExplicitOpen] = useState<boolean | null>(null)
  const [showChoices, setShowChoices] = useState(false)
  const [explicitPreferencesAllowed, setExplicitPreferencesAllowed] = useState<
    boolean | null
  >(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const customPreferencesAllowed =
    explicitPreferencesAllowed ?? consent === "preferences"

  const openPreferences = useCallback(() => {
    const focused = document.activeElement
    returnFocus.current = focused instanceof HTMLElement ? focused : null
    setError(null)
    setExplicitOpen(true)
    setShowChoices(true)
    setExplicitPreferencesAllowed(null)
  }, [])

  function closePreferences() {
    setExplicitOpen(false)
    setShowChoices(false)
  }

  // Delay the auto-open for new visitors so the page content renders first,
  // then the cookie popup fades in after a short moment.
  const [delayedAutoOpen, setDelayedAutoOpen] = useState(false)
  const [inlineNotices, setInlineNotices] = useState(0)
  const registerInlineNotice = useCallback(() => {
    setInlineNotices((count) => count + 1)
    return () => setInlineNotices((count) => count - 1)
  }, [])
  const shouldAutoOpen = consent === null && inlineNotices === 0
  useEffect(() => {
    if (!shouldAutoOpen) return
    const timer = setTimeout(() => setDelayedAutoOpen(true), 800)
    return () => clearTimeout(timer)
  }, [shouldAutoOpen])

  // Automatically show only to new visitors (consent === null) unless explicitly closed.
  // For auto-open (new visitors), wait for the delay; explicit open/close takes precedence.
  const isOpen = explicitOpen ?? (shouldAutoOpen && delayedAutoOpen)

  function choose(nextConsent: CookieConsent) {
    setError(null)
    startTransition(async () => {
      try {
        const savedConsent = await saveCookieConsentAction(nextConsent)
        if (!savedConsent) {
          setError("Your preference could not be saved. Please try again.")
          return
        }
        if (savedConsent === "essential") clearOptionalBrowserStorage()
        closePreferences()
        setExplicitPreferencesAllowed(null)
        window.dispatchEvent(new Event(cookieConsentChangedEvent))
      } catch {
        setError("Your preference could not be saved. Please try again.")
      }
    })
  }

  function handleSaveChoices() {
    choose(customPreferencesAllowed ? "preferences" : "essential")
  }

  const contextValue = useMemo<CookieConsentContextValue>(
    () => ({
      consent,
      openPreferences,
      preferenceStorageAllowed: consent === "preferences",
      registerInlineNotice,
    }),
    [consent, openPreferences, registerInlineNotice],
  )

  const welcomeView =
    isOpen && showChoices
      ? document.getElementById("welcome-cookie-view")
      : null
  const closeButton = (
    <button
      aria-label={welcomeView ? "Back to welcome" : "Close cookie settings"}
      className={showChoices ? "cookie-sheet__close" : "cookie-consent__close"}
      disabled={pending}
      onClick={closePreferences}
      type="button"
    >
      {welcomeView ? (
        <ArrowLeft aria-hidden="true" size={20} />
      ) : (
        <X aria-hidden="true" size={17} />
      )}
    </button>
  )
  const errorMessage = error ? (
    <p className="cookie-consent__error" role="alert">
      {error}
    </p>
  ) : null
  const banner = (
    <>
      <div className="cookie-consent__heading">
        <span className="cookie-consent__icon" aria-hidden="true">
          <Cookie />
        </span>
        <div>
          <span className="cookie-consent__eyebrow">Your privacy</span>
          <p className="cookie-consent__title" id="cookie-consent-title">
            Cookies &amp; privacy
          </p>
          <p id="cookie-consent-description">
            Essential cookies enable secure sign-in. With your permission,
            optional storage remembers preferences.{" "}
            <Link
              href="/privacy"
              onNavigate={closePreferences}
              prefetch={false}
            >
              Read our privacy policy
            </Link>
          </p>
        </div>
        {closeButton}
      </div>
      {errorMessage}
      <div className="cookie-consent__actions">
        <button
          className="cookie-consent__btn cookie-consent__btn--equal"
          disabled={pending}
          onClick={() => choose("preferences")}
          type="button"
        >
          Accept all
        </button>
        <button
          className="cookie-consent__btn cookie-consent__btn--equal"
          disabled={pending}
          onClick={() => choose("essential")}
          type="button"
        >
          Essential only
        </button>
      </div>
    </>
  )

  return (
    <CookieConsentContext.Provider value={contextValue}>
      {children}
      {isOpen &&
        (showChoices ? (
          <Dialog.Root
            open
            onOpenChange={(open) => {
              if (!open && !pending) closePreferences()
            }}
          >
            <Dialog.Portal
              container={
                welcomeView ?? document.getElementById("app-device-viewport")
              }
            >
              {!welcomeView && (
                <Dialog.Overlay className="cookie-sheet__overlay" />
              )}
              <Dialog.Content
                aria-modal="true"
                className="cookie-sheet"
                onCloseAutoFocus={(event) => {
                  event.preventDefault()
                  returnFocus.current?.focus({ preventScroll: true })
                }}
              >
                <span aria-hidden="true" className="cookie-sheet__grip" />
                <header>
                  {welcomeView && closeButton}
                  <Dialog.Title>Manage cookie choices</Dialog.Title>
                  {!welcomeView && closeButton}
                </header>
                <Dialog.Description className="sr-only">
                  Choose what Traketo can remember on this device.
                </Dialog.Description>
                <div className="cookie-sheet__details">
                  <section
                    className="cookie-sheet__list"
                    aria-label="Cookie choices"
                  >
                    <div className="cookie-sheet__row">
                      <span className="cookie-sheet__icon">
                        <ShieldCheck aria-hidden="true" size={19} />
                      </span>
                      <div>
                        <strong>Essential cookies &amp; storage</strong>
                        <p>Keep you signed in securely.</p>
                      </div>
                      <span className="cookie-sheet__badge">Always active</span>
                    </div>
                    <label className="cookie-sheet__row">
                      <span className="cookie-sheet__icon">
                        <SlidersHorizontal aria-hidden="true" size={18} />
                      </span>
                      <span>
                        <strong>Optional preferences</strong>
                        <span id="optional-storage-description">
                          Remember which alerts you’ve read and notices you’ve
                          dismissed.
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        aria-label="Toggle optional preferences"
                        aria-describedby="optional-storage-description"
                        checked={customPreferencesAllowed}
                        disabled={pending}
                        onChange={(e) =>
                          setExplicitPreferencesAllowed(e.target.checked)
                        }
                      />
                    </label>
                  </section>
                  <Link
                    className="cookie-sheet__policy"
                    href="/privacy"
                    onNavigate={closePreferences}
                    prefetch={false}
                  >
                    Read our privacy policy{" "}
                    <ChevronRight aria-hidden="true" size={15} />
                  </Link>
                </div>
                {errorMessage}
                <div className="cookie-sheet__actions">
                  <button
                    type="button"
                    aria-label="Essential cookies only (withdraw consent)"
                    disabled={pending}
                    onClick={() => choose("essential")}
                  >
                    Essential only
                  </button>
                  <button
                    type="button"
                    disabled={
                      pending ||
                      (consent !== null &&
                        customPreferencesAllowed ===
                          (consent === "preferences"))
                    }
                    onClick={handleSaveChoices}
                  >
                    {pending ? "Saving…" : "Save choices"}
                  </button>
                </div>
              </Dialog.Content>
            </Dialog.Portal>
          </Dialog.Root>
        ) : (
          <div className="cookie-consent-overlay cookie-consent-overlay--bar">
            <div
              aria-describedby="cookie-consent-description"
              aria-labelledby="cookie-consent-title"
              className="cookie-consent"
              role="dialog"
            >
              {banner}
            </div>
          </div>
        ))}
    </CookieConsentContext.Provider>
  )
}

export function CookieSettingsButton() {
  const { consent, openPreferences } = useCookieConsent()

  return (
    <button
      className="cookie-settings-inline"
      onClick={openPreferences}
      type="button"
    >
      <Cookie aria-hidden="true" />
      Cookie settings
      {consent
        ? ` · ${consent === "preferences" ? "Preferences allowed" : "Essential only"}`
        : ""}
    </button>
  )
}

export function ProfileCookieSettingsButton() {
  const { consent, openPreferences } = useCookieConsent()

  return (
    <button
      className="profile-help-settings__action"
      onClick={openPreferences}
      type="button"
    >
      <span>
        <Cookie aria-hidden="true" />
      </span>
      <div>
        <strong>Cookie preferences</strong>
        <small>
          {consent === "preferences"
            ? "Optional preferences allowed"
            : consent === "essential"
              ? "Essential cookies only"
              : "Manage storage choices"}
        </small>
      </div>
      <ChevronRight aria-hidden="true" />
    </button>
  )
}
