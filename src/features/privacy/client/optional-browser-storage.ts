"use client"

import { appearanceKey } from "@/components/system/appearance"
import {
  cookieConsentName,
  parseCookieConsent,
} from "@/features/privacy/domain/cookie-consent"

export const cookieConsentChangedEvent = "traketo:cookie-consent-changed"
export const readDeadlineStorageKey = "questly:read-deadline-alerts"
export const todayPromoStorageKey = "questly-today-promo-dismissed"
/** Set once the first-launch intro on /sign-in has been seen on this device. */
export const onboardingSeenStorageKey = "traketo-onboarding-seen"

const optionalStorageKeys = [
  appearanceKey,
  readDeadlineStorageKey,
  todayPromoStorageKey,
  onboardingSeenStorageKey,
] as const

function consentCookieValue(): string | null {
  if (typeof document === "undefined") return null

  for (const part of document.cookie.split(";")) {
    const [name, ...valueParts] = part.trim().split("=")
    if (name === cookieConsentName) {
      return decodeURIComponent(valueParts.join("="))
    }
  }

  return null
}

export function readCookieConsent() {
  return parseCookieConsent(consentCookieValue())
}

export function hasPreferenceStorageConsent(): boolean {
  return readCookieConsent() === "preferences"
}

export function clearOptionalBrowserStorage(): void {
  for (const key of optionalStorageKeys) {
    try {
      window.localStorage.removeItem(key)
    } catch {
      // Consent withdrawal still succeeds when storage is unavailable.
    }
  }
}
