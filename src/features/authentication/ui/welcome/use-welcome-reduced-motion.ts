"use client"

import { useSyncExternalStore } from "react"

const reducedMotionQuery = "(prefers-reduced-motion: reduce)"

function subscribe(onChange: () => void) {
  const preference = window.matchMedia?.(reducedMotionQuery)
  preference?.addEventListener("change", onChange)
  return () => preference?.removeEventListener("change", onChange)
}

function reducedMotion() {
  return window.matchMedia?.(reducedMotionQuery).matches ?? false
}

/** Use the same first render on the server and while React hydrates. */
export function useWelcomeReducedMotion() {
  return useSyncExternalStore(subscribe, reducedMotion, () => false)
}
