"use client"

import { useEffect, useRef, useState } from "react"

import { RollingNumber } from "@/components/system/rolling-number"

export type StatusTabBucket = "active" | "missed" | "completed"

const TABS: readonly { bucket: StatusTabBucket; label: string }[] = [
  { bucket: "active", label: "Upcoming" },
  { bucket: "missed", label: "Missed" },
  { bucket: "completed", label: "Done" },
]

export function todayBucketElementId(bucket: StatusTabBucket) {
  return `today-bucket-${bucket}`
}

/** The nearest ancestor that scrolls (the app's main area), else the page. */
function scrollParent(element: HTMLElement): Element {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)
    if (
      (overflowY === "auto" || overflowY === "scroll") &&
      node.scrollHeight > node.clientHeight
    )
      return node
  }
  return document.scrollingElement ?? document.documentElement
}

/** Keys that scroll the page: pressing one hands the tabs back to the scroll. */
const scrollKeys = new Set([
  "ArrowDown",
  "ArrowUp",
  "End",
  "Home",
  "PageDown",
  "PageUp",
  " ",
])

/**
 * Upcoming / Missed / Done with live counts (an empty list shows no badge).
 * Every section stays on the page; a tab jumps to its section, and the
 * tab for the list you have scrolled to lights up.
 *
 * A tapped tab stays lit while the page scrolls to it, even when a short
 * page cannot bring that list all the way up, until you scroll yourself.
 */
export function TodayStatusTabs({
  counts,
}: Readonly<{ counts: Readonly<Record<StatusTabBucket, number>> }>) {
  const [current, setCurrent] = useState<StatusTabBucket>("active")
  /** The tab last tapped, kept lit until the reader scrolls by hand. */
  const pinned = useRef<StatusTabBucket | null>(null)
  // Re-observe only when sections appear or disappear, not on every render.
  const sectionsKey = TABS.map(({ bucket }) => counts[bucket] > 0).join()

  useEffect(() => {
    let frame = 0
    // A list is current once its top passes a line just under the sticky
    // tabs row. Near the end of the page that line slides down to the
    // bottom of the screen, so lists too short to reach the tabs still
    // light up, in order, as the last of the page scrolls into view. On a
    // page that hardly scrolls, the line travels the whole way.
    function update() {
      frame = 0
      if (pinned.current) return
      const sections = TABS.map(({ bucket }) => ({
        bucket,
        element: document.getElementById(todayBucketElementId(bucket)),
      })).filter(
        (item): item is { bucket: StatusTabBucket; element: HTMLElement } =>
          Boolean(item.element),
      )
      if (!sections.length) return
      const controls = document.querySelector(".today-controls")
      const base = (controls?.getBoundingClientRect().bottom ?? 0) + 24
      const scroller = scrollParent(sections[0]!.element)
      const bottomEdge =
        scroller === document.scrollingElement
          ? window.innerHeight
          : scroller.getBoundingClientRect().bottom
      const maxScroll = scroller.scrollHeight - scroller.clientHeight
      let line = base
      if (maxScroll > 1) {
        const travel = Math.max(0, bottomEdge - 8 - base)
        const stretch = Math.min(travel, maxScroll)
        const remaining = Math.max(0, maxScroll - scroller.scrollTop)
        const progress =
          stretch > 0 ? Math.min(1, Math.max(0, 1 - remaining / stretch)) : 0
        line = base + progress * travel
      }
      let next = sections[0]!.bucket
      for (const { bucket, element } of sections) {
        const rect = element.getBoundingClientRect()
        // Skip lists with no size yet (nothing laid out to scroll to).
        if (rect.height > 0 && rect.top <= line) next = bucket
      }
      setCurrent(next)
    }
    function schedule() {
      if (!frame) frame = window.requestAnimationFrame(update)
    }
    // Scrolling by hand (wheel, finger, keys) hands the tabs back to the
    // scroll position; a tapped tab's own smooth scroll does not.
    function release() {
      if (!pinned.current) return
      pinned.current = null
      schedule()
    }
    function releaseOnKey(event: KeyboardEvent) {
      if (scrollKeys.has(event.key)) release()
    }
    update()
    window.addEventListener("wheel", release, { passive: true })
    window.addEventListener("touchmove", release, { passive: true })
    window.addEventListener("keydown", releaseOnKey)
    // Capture scrolls from any scrolling ancestor, not just the window.
    document.addEventListener("scroll", schedule, {
      capture: true,
      passive: true,
    })
    window.addEventListener("resize", schedule)
    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      document.removeEventListener("scroll", schedule, { capture: true })
      window.removeEventListener("resize", schedule)
      window.removeEventListener("wheel", release)
      window.removeEventListener("touchmove", release)
      window.removeEventListener("keydown", releaseOnKey)
    }
  }, [sectionsKey])

  function jump(bucket: StatusTabBucket) {
    pinned.current = bucket
    setCurrent(bucket)
    document.getElementById(todayBucketElementId(bucket))?.scrollIntoView({
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
      block: "start",
    })
  }

  return (
    <nav
      aria-label="Task sections"
      className="today-status-tabs glide-track"
      data-dense={TABS.some(({ bucket }) => counts[bucket] >= 10) || undefined}
    >
      {TABS.map(({ bucket, label }) => (
        <button
          aria-current={current === bucket ? "true" : undefined}
          className="today-status-tab"
          data-bucket={bucket}
          disabled={bucket !== "active" && counts[bucket] === 0}
          key={bucket}
          onClick={() => jump(bucket)}
          type="button"
        >
          {label}
          {counts[bucket] > 0 ? (
            <>
              {" "}
              <span className="today-status-tab__count">
                <RollingNumber value={counts[bucket]} />
              </span>
            </>
          ) : null}
        </button>
      ))}
    </nav>
  )
}
