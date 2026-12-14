"use client"

import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
} from "react"

/** Past this many pixels a release closes the sheet. */
const closeDistancePx = 110
/** A quick flick closes it from a shorter drag: average speed over the
 * whole pull, in px per ms. */
const closeVelocity = 0.4
const flickMinPx = 30
/** Movement before a press becomes a drag, so taps still tap. */
const dragSlopPx = 6
/** An upward pull this far asks the sheet to grow (see onPullUp). */
const pullUpPx = 24
const slideOutMs = 200
const settleEase = "0.2s cubic-bezier(0.22, 1, 0.36, 1)"
/** Marks the history entry a sheet adds while it is open. */
const historyKey = "traketoSheet"

const noDrag = "input, textarea, select, button, a, [role='button']"

function reducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

function historyToken(): unknown {
  const state: unknown = window.history.state
  return state && typeof state === "object"
    ? (state as Record<string, unknown>)[historyKey]
    : undefined
}

/** The dimmed backdrop rendered just before the sheet in its portal. */
function overlayOf(sheet: HTMLElement): HTMLElement | null {
  const previous = sheet.previousElementSibling
  return previous instanceof HTMLElement &&
    previous.dataset.slot?.endsWith("overlay")
    ? previous
    : null
}

/**
 * A bottom sheet that closes the ways phones close sheets:
 *
 * - pulled down (or flicked): it follows the finger through the
 *   `--sheet-drag` property and the backdrop fades with it, then it either
 *   slides away or settles back;
 * - the phone's back button or back swipe: opening adds a history entry
 *   on the same URL, and going back closes the sheet instead of leaving
 *   the page. Closing any other way takes that entry off again.
 *
 * `dragFrom` limits where a pull may start, for sheets whose body scrolls.
 * `onPullUp`, when given, is called once for an upward pull from there,
 * so a compact sheet can grow to full height.
 */
export function useSheetDismiss({
  disabled,
  dragFrom,
  onClose,
  onPullUp,
  open,
}: Readonly<{
  disabled: boolean
  dragFrom?: string | undefined
  onClose: () => void
  onPullUp?: (() => void) | undefined
  open: boolean
}>) {
  const drag = useRef<{
    dragging: boolean
    id: number
    startT: number
    startY: number
  } | null>(null)
  const closing = useRef(false)
  const entry = useRef<string | null>(null)
  const onCloseRef = useRef(onClose)

  useEffect(() => {
    onCloseRef.current = onClose
  })

  useEffect(() => {
    if (!open) return
    const token = `sheet-${Math.random().toString(36).slice(2)}`
    const onPop = () => {
      if (entry.current === token && historyToken() !== token) {
        entry.current = null
        onCloseRef.current()
      }
    }
    // A tick late, so React's development double-run of effects does not
    // push an entry and pop it straight back.
    const timer = window.setTimeout(() => {
      window.history.pushState(
        { ...(window.history.state as object | null), [historyKey]: token },
        "",
      )
      entry.current = token
      window.addEventListener("popstate", onPop)
    })
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("popstate", onPop)
      if (entry.current === token) {
        entry.current = null
        window.history.back()
      }
    }
  }, [open])

  /**
   * Take the sheet's history entry off before `next` runs: for a close
   * followed by navigation or a refresh, which must not race the step back.
   */
  function leaveThen(next: () => void) {
    if (entry.current === null) {
      next()
      return
    }
    entry.current = null
    window.addEventListener("popstate", () => next(), { once: true })
    window.history.back()
  }

  function settle(sheet: HTMLElement, offset: number) {
    sheet.dataset.sheetSettling = ""
    sheet.style.setProperty("--sheet-drag", `${offset}px`)
    const overlay = overlayOf(sheet)
    if (overlay) {
      overlay.style.transition = `opacity ${settleEase}`
      overlay.style.opacity = offset > 0 ? "0" : ""
    }
  }

  function slideAway(sheet: HTMLElement | null) {
    if (closing.current) return
    closing.current = true
    if (!sheet || reducedMotion()) {
      onClose()
      closing.current = false
      return
    }
    settle(sheet, sheet.offsetHeight)
    window.setTimeout(() => {
      onClose()
      closing.current = false
    }, slideOutMs)
  }

  function onPointerDown(event: ReactPointerEvent<HTMLElement>) {
    if (disabled || closing.current || event.button !== 0) return
    const target = event.target as HTMLElement
    if (target.closest(noDrag)) return
    // The sheet's own bare edge (around the grip) counts as the strip too.
    if (dragFrom && target !== event.currentTarget && !target.closest(dragFrom))
      return
    drag.current = {
      dragging: false,
      id: event.pointerId,
      startT: event.timeStamp,
      startY: event.clientY,
    }
  }

  function onPointerMove(event: ReactPointerEvent<HTMLElement>) {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    const sheet = event.currentTarget
    const dy = event.clientY - state.startY
    if (!state.dragging) {
      if (Math.abs(dy) < dragSlopPx) return
      // An upward start is not a dismiss. With onPullUp it may be a pull
      // to grow: wait until it is clearly one, then hand it over once.
      if (dy < 0) {
        if (!onPullUp) {
          drag.current = null
        } else if (dy <= -pullUpPx) {
          drag.current = null
          onPullUp()
        }
        return
      }
      state.dragging = true
      // Older engines (and jsdom) lack pointer capture; the drag still works.
      sheet.setPointerCapture?.(event.pointerId)
      delete sheet.dataset.sheetSettling
      sheet.dataset.sheetDragging = ""
    }
    const offset = Math.max(0, dy)
    sheet.style.setProperty("--sheet-drag", `${offset}px`)
    const overlay = overlayOf(sheet)
    if (overlay) {
      const height = Math.max(1, sheet.offsetHeight)
      overlay.style.transition = "none"
      overlay.style.opacity = String(Math.max(0, 1 - offset / height))
    }
  }

  function onPointerEnd(event: ReactPointerEvent<HTMLElement>) {
    const state = drag.current
    if (!state || state.id !== event.pointerId) return
    drag.current = null
    if (!state.dragging) return
    const sheet = event.currentTarget
    delete sheet.dataset.sheetDragging
    if (sheet.hasPointerCapture?.(event.pointerId)) {
      sheet.releasePointerCapture(event.pointerId)
    }
    const dy = event.clientY - state.startY
    const elapsed = Math.max(1, event.timeStamp - state.startT)
    const flick = dy > flickMinPx && dy / elapsed > closeVelocity
    if (event.type !== "pointercancel" && (dy > closeDistancePx || flick)) {
      slideAway(sheet)
    } else {
      settle(sheet, 0)
    }
  }

  return {
    dismiss: slideAway,
    leaveThen,
    sheetProps: {
      onPointerCancel: onPointerEnd,
      onPointerDown,
      onPointerMove,
      onPointerUp: onPointerEnd,
    },
  }
}
