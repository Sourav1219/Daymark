"use client"

import type { Route } from "next"
import Link from "next/link"
import { useRouter } from "next/navigation"

type BackButtonProps = Readonly<{
  /** Accessible label for screen readers. */
  "aria-label"?: string
  /** CSS class applied to the rendered element. */
  className?: string
  /** Content (icon / text) rendered inside the button or link. */
  children: React.ReactNode
  /**
   * Fallback href used when there is no browser history entry to go back to
   * (e.g. user opened the page in a new tab directly).
   */
  fallbackHref: Route
}>

/**
 * A back-navigation control that uses `router.back()` when browser history
 * exists so the previous page is restored from Next.js's client-side cache
 * (no server round-trip). Falls back to a plain `<Link>` when there is no
 * history to pop — e.g. the user landed on the page directly.
 */
export function BackButton({
  "aria-label": ariaLabel = "Go back",
  className,
  children,
  fallbackHref,
}: BackButtonProps) {
  const router = useRouter()

  return (
    <Link
      aria-label={ariaLabel}
      className={className}
      href={fallbackHref}
      onNavigate={(event) => {
        const { navigation } = window as Window & {
          navigation?: { canGoBack: boolean }
        }
        const canGoBack = navigation?.canGoBack ?? window.history.length > 1
        if (!canGoBack) return
        event.preventDefault()
        router.back()
      }}
    >
      {children}
      <span className="sr-only">{ariaLabel}</span>
    </Link>
  )
}
