"use client"

import { usePathname, useSearchParams } from "next/navigation"
import { Suspense, useEffect, useState } from "react"

/** Hide a stuck bar if a navigation never completes (e.g. it was cancelled). */
const giveUpAfterMs = 15_000

function currentKey(pathname: string, search: string) {
  return search ? `${pathname}?${search}` : pathname
}

function isInAppNavigation(event: MouseEvent): URL | null {
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  ) {
    return null
  }
  const anchor =
    event.target instanceof Element ? event.target.closest("a[href]") : null
  if (
    !(anchor instanceof HTMLAnchorElement) ||
    anchor.hasAttribute("download") ||
    (anchor.target && anchor.target !== "_self")
  ) {
    return null
  }
  const url = new URL(anchor.href, window.location.href)
  if (url.origin !== window.location.origin) return null
  // Same page (or only the #hash differs): nothing will load.
  if (
    url.pathname === window.location.pathname &&
    url.search === window.location.search
  ) {
    return null
  }
  return url
}

function NavigationProgressBar() {
  const pathname = usePathname()
  const search = useSearchParams().toString()
  const key = currentKey(pathname, search)
  // The page a navigation started from. The bar shows while we are still on
  // it; the moment the URL changes the key no longer matches and it hides.
  const [startedOn, setStartedOn] = useState<string | null>(null)

  useEffect(() => {
    let giveUp: ReturnType<typeof setTimeout> | undefined
    function onClick(event: MouseEvent) {
      if (!isInAppNavigation(event)) return
      setStartedOn(
        currentKey(window.location.pathname, window.location.search.slice(1)),
      )
      clearTimeout(giveUp)
      giveUp = setTimeout(() => setStartedOn(null), giveUpAfterMs)
    }
    // Capture phase: runs before Next's Link handler starts the transition.
    document.addEventListener("click", onClick, true)
    return () => {
      document.removeEventListener("click", onClick, true)
      clearTimeout(giveUp)
    }
  }, [])

  const active = startedOn !== null && startedOn === key

  return (
    <div
      aria-hidden="true"
      className="navigation-progress"
      data-active={active}
    />
  )
}

/**
 * A thin bar along the top of the screen while an in-app link is loading, so
 * every tap gets visible feedback even when the server is slow to answer. It
 * fades in only after a short delay, so fast navigations never flash it.
 */
export function NavigationProgress() {
  return (
    <Suspense fallback={null}>
      <NavigationProgressBar />
    </Suspense>
  )
}
