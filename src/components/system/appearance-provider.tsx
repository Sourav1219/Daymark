"use client"

import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react"
import { appearanceKey, systemDarkQuery, type Appearance } from "./appearance"
import {
  cookieConsentChangedEvent,
  hasPreferenceStorageConsent,
} from "@/features/privacy/client/optional-browser-storage"

function mode(value?: string | null): Appearance {
  return value === "dark" || value === "light" ? value : "system"
}

function persist(value: Appearance) {
  try {
    if (!hasPreferenceStorageConsent()) return false
    if (value === "system") localStorage.removeItem(appearanceKey)
    else localStorage.setItem(appearanceKey, value)
    return true
  } catch {
    return false
  }
}

const AppearanceContext = createContext<{
  preference: Appearance
  dark: boolean
  temporary: boolean
  select: (value: Appearance) => void
}>({ preference: "system", dark: false, temporary: false, select: () => {} })

export function useAppearance() {
  return useContext(AppearanceContext)
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [preference, setPreference] = useState<Appearance>("system")
  const [dark, setDark] = useState(false)
  const [temporary, setTemporary] = useState(false)

  function apply(value: Appearance) {
    const root = document.documentElement
    const resolved =
      value === "dark" ||
      (value === "system" &&
        window.matchMedia?.(systemDarkQuery).matches === true)
    root.dataset.appearance = value
    root.classList.toggle("dark", resolved)
    const theme = document.querySelector<HTMLMetaElement>(
      'meta[name="theme-color"]',
    )
    if (theme) theme.content = resolved ? "#101010" : "#eaf1fe"
    setPreference(value)
    setDark(resolved)
  }

  useEffect(() => {
    const system = window.matchMedia?.(systemDarkQuery)
    const current = () => mode(document.documentElement.dataset.appearance)
    function refresh() {
      apply(current())
    }
    function sync(event: StorageEvent) {
      if (event.key !== appearanceKey && event.key !== null) return
      if (!hasPreferenceStorageConsent() && event.newValue !== null) return
      setTemporary(false)
      apply(mode(event.newValue))
    }
    function onConsent() {
      if (hasPreferenceStorageConsent()) setTemporary(!persist(current()))
      else {
        setTemporary(false)
        apply("system")
      }
    }
    refresh()
    system?.addEventListener("change", refresh)
    window.addEventListener("storage", sync)
    window.addEventListener(cookieConsentChangedEvent, onConsent)
    return () => {
      system?.removeEventListener("change", refresh)
      window.removeEventListener("storage", sync)
      window.removeEventListener(cookieConsentChangedEvent, onConsent)
    }
  }, [])

  function select(value: Appearance) {
    if (value === preference) return
    const root = document.documentElement
    if (
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      document.startViewTransition &&
      !document.documentElement.hasAttribute("data-auth-transition")
    ) {
      root.dataset.appearanceTransition = ""
      const transition = document.startViewTransition(() => apply(value))
      void transition.finished.finally(() => {
        delete root.dataset.appearanceTransition
      })
    } else apply(value)
    setTemporary(!persist(value))
  }

  return (
    <AppearanceContext.Provider value={{ preference, dark, temporary, select }}>
      {children}
    </AppearanceContext.Provider>
  )
}
