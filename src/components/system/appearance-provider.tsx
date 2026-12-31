"use client"

import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { flushSync } from "react-dom"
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
    if (!hasPreferenceStorageConsent()) return
    if (value === "system") localStorage.removeItem(appearanceKey)
    else localStorage.setItem(appearanceKey, value)
  } catch {
    // A blocked storage API still allows switching for this visit.
  }
}

const AppearanceContext = createContext<{
  dark: boolean
  toggle: (trigger: HTMLElement) => void
}>({ dark: false, toggle: () => {} })

export function useAppearance() {
  return useContext(AppearanceContext)
}

export function AppearanceProvider({ children }: { children: ReactNode }) {
  const wipe = useRef<ViewTransition | null>(null)
  const [dark, setDark] = useState(false)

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
      apply(mode(event.newValue))
    }
    function onConsent() {
      if (hasPreferenceStorageConsent()) persist(current())
      else {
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

  function toggle(trigger: HTMLElement) {
    const root = document.documentElement
    const update = () => {
      const next = root.classList.contains("dark") ? "light" : "dark"
      apply(next)
      persist(next)
    }
    if (
      !document.startViewTransition ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches ||
      root.hasAttribute("data-auth-transition")
    ) {
      update()
      return
    }

    // Anchor both pointer and keyboard changes to the Profile button.
    const rect = trigger.getBoundingClientRect()
    const x = rect.left + rect.width / 2
    const y = rect.top + rect.height / 2
    wipe.current?.skipTransition()
    root.style.setProperty("--wipe-origin", `${x}px ${y}px`)
    root.dataset.appearanceTransition = ""
    const transition = document.startViewTransition(() => flushSync(update))
    wipe.current = transition
    void transition.finished.finally(() => {
      if (wipe.current !== transition) return
      wipe.current = null
      delete root.dataset.appearanceTransition
      root.style.removeProperty("--wipe-origin")
    })
  }

  return (
    <AppearanceContext.Provider value={{ dark, toggle }}>
      {children}
    </AppearanceContext.Provider>
  )
}
