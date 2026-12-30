"use client"

import { useSyncExternalStore } from "react"

function subscribe() {
  return () => {}
}

/**
 * True when this render can read the browser (localStorage, the clock):
 * every render after hydration, and the very first one when a page is drawn
 * in the browser after a tap. False only while hydrating server HTML, where
 * reading the browser would draw something the server did not.
 */
export function useBrowserRender(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )
}
