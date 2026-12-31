"use client"

import { useAppearance } from "@/components/system/appearance-provider"
import Script from "next/script"
import { useCallback, useEffect, useRef, useState } from "react"

type TurnstileApi = Readonly<{
  remove: (widgetId: string) => void
  render: (
    container: HTMLElement,
    options: Readonly<{
      action: string
      appearance: "always" | "interaction-only"
      "after-interactive-callback": () => void
      "before-interactive-callback": () => void
      callback: (token: string) => void
      "error-callback": () => void
      "expired-callback": () => void
      "response-field": boolean
      sitekey: string
      size: "compact" | "flexible"
      theme: "light" | "dark"
    }>,
  ) => string
  reset: (widgetId: string) => void
}>

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

type TurnstileWidgetProps = Readonly<{
  /**
   * "interaction-only" keeps the widget hidden while Cloudflare checks the
   * browser silently, and shows it only when a visitor must click it. The
   * token is required by the server either way.
   */
  appearance?: "always" | "interaction-only"
  /** Called when the check needs (true) or no longer needs (false) a click. */
  onInteractionChange?: (needed: boolean) => void
  /** Called when the check cannot load or errors, so callers can stop waiting. */
  onUnavailable?: () => void
  onVerifiedChange: (verified: boolean) => void
  resetSignal: unknown
  siteKey: string
}>

export function TurnstileWidget({
  appearance = "always",
  onInteractionChange,
  onUnavailable,
  onVerifiedChange,
  resetSignal,
  siteKey,
}: TurnstileWidgetProps) {
  const { dark } = useAppearance()
  const [ready, setReady] = useState(false)
  const containerRef = useRef<HTMLDivElement>(null)
  const widgetIdRef = useRef<string | null>(null)
  const [token, setToken] = useState("")
  const [unavailable, setUnavailable] = useState(false)

  const clearVerification = useCallback(() => {
    setToken("")
    onVerifiedChange(false)
  }, [onVerifiedChange])

  useEffect(() => {
    const container = containerRef.current
    const api = window.turnstile
    if (!ready || !container || !api) return

    // Flexible widgets need at least 300 CSS pixels. Only restart verification
    // when the available width changes size class or the theme changes.
    let size: "compact" | "flexible" | undefined
    let generation = 0
    function render(width: number) {
      if (!container || !api || width <= 0) return
      const next = width < 300 ? "compact" : "flexible"
      if (size === next) return
      size = next
      const id = ++generation
      if (widgetIdRef.current) api.remove(widgetIdRef.current)
      clearVerification()
      onInteractionChange?.(false)
      widgetIdRef.current = api.render(container, {
        action: "authentication",
        appearance,
        "after-interactive-callback": () => {
          if (id === generation) onInteractionChange?.(false)
        },
        "before-interactive-callback": () => {
          if (id === generation) onInteractionChange?.(true)
        },
        callback: (response) => {
          if (id !== generation) return
          setUnavailable(false)
          setToken(response)
          onVerifiedChange(true)
        },
        "error-callback": () => {
          if (id !== generation) return
          setUnavailable(true)
          clearVerification()
          onUnavailable?.()
        },
        "expired-callback": () => {
          if (id === generation) clearVerification()
        },
        "response-field": false,
        sitekey: siteKey,
        size,
        theme: dark ? "dark" : "light",
      })
    }
    const observer = new ResizeObserver(([entry]) => {
      if (entry) render(entry.contentRect.width)
    })
    observer.observe(container)
    return () => {
      generation++
      observer.disconnect()
      if (widgetIdRef.current) api.remove(widgetIdRef.current)
      widgetIdRef.current = null
    }
  }, [
    appearance,
    clearVerification,
    dark,
    onInteractionChange,
    onUnavailable,
    onVerifiedChange,
    ready,
    siteKey,
  ])

  useEffect(() => {
    const widgetId = widgetIdRef.current
    if (!widgetId || !window.turnstile) return

    clearVerification()
    window.turnstile.reset(widgetId)
  }, [clearVerification, resetSignal])

  return (
    <div className="auth__turnstile">
      <Script
        onError={() => {
          setUnavailable(true)
          clearVerification()
          onUnavailable?.()
        }}
        onReady={() => setReady(true)}
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
      />
      <div ref={containerRef} />
      <input name="cf-turnstile-response" type="hidden" value={token} />
      {unavailable ? (
        <p className="auth__field-error" role="alert">
          The security check could not load. Check your connection and retry.
        </p>
      ) : null}
    </div>
  )
}
