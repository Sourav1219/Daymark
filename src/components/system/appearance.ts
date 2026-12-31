import {
  cookieConsentName,
  cookieConsentValues,
} from "@/features/privacy/domain/cookie-consent"

export const appearanceKey = "traketo:appearance"
export const systemDarkQuery = "(prefers-color-scheme: dark)"
export const appearances = ["system", "light", "dark"] as const
export type Appearance = (typeof appearances)[number]

// Runs before body paint, including on cached public pages. Only constants
// are interpolated. The request nonce is supplied by the root layout.
export const appearanceScript = `(() => {
  const root = document.documentElement
  let mode = "system"
  try {
    if (document.cookie.split(/;\\s*/).includes("${cookieConsentName}=${cookieConsentValues.preferences}")) {
      const saved = localStorage.getItem("${appearanceKey}")
      if (saved === "light" || saved === "dark") mode = saved
    }
  } catch {}
  root.dataset.appearance = mode
  root.classList.toggle("dark", mode === "dark" || (mode === "system" && matchMedia("${systemDarkQuery}").matches))
})()`
