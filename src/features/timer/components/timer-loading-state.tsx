"use client"

import {
  ChevronRight,
  Minus,
  PencilLine,
  Play,
  Plus,
  Users,
} from "lucide-react"
import { useMemo } from "react"

import "@/app/styles/progress-page.css"
import "@/app/styles/timer-page.css"

import { SkeletonLine } from "@/components/system/skeleton-line"
import { Button } from "@/components/ui/button"
import {
  readDeviceTimerPrefs,
  timerModeNames,
  timerPresets,
  timerStartLabel,
} from "@/features/timer/domain/timer-modes"
import { useBrowserRender } from "@/lib/hooks/use-browser-render"

function clock(minutes: number) {
  const hours = Math.floor(minutes / 60)
  const rest = String(minutes % 60).padStart(2, "0")
  return hours > 0 ? `${hours}:${rest}:00` : `${rest}:00`
}

/**
 * The Timer page while it loads, built from the page's own elements so every
 * part is the size and in the place of what replaces it: header, modes, the
 * ring with its steppers, subject, pick-up chips, Start, stats, today's
 * sessions and Study together. Fixed words show as they are, and so do
 * this device's own choices (the mode, its length, Start's label) once it
 * is drawn in the browser; only what the server decides shows as a bar.
 */
export function TimerLoadingState() {
  const browser = useBrowserRender()
  // A running session's screen differs; with one on this device the mode
  // and time wait as bars rather than guess.
  const device = useMemo(() => {
    if (!browser) return null
    const prefs = readDeviceTimerPrefs()
    return prefs.hasSession ? null : prefs
  }, [browser])
  const minutes = device ? device.lengths[device.mode] : 0

  return (
    <div
      aria-label="Loading Timer"
      className="tp exact-route-loading"
      role="status"
    >
      <span className="sr-only">Loading Timer</span>
      <header className="tp-head">
        <div>
          <h1>Timer</h1>
          <p className="tp-head__today">
            <SkeletonLine width="8.5rem" />
          </p>
        </div>
      </header>

      <section aria-hidden="true" className="tp-timer">
        <div className="tp-modes">
          {timerPresets.map((preset) => (
            <span
              className="tp-modes__item"
              data-active={device?.mode === preset.id}
              key={preset.id}
            >
              {timerModeNames[preset.id]}
            </span>
          ))}
        </div>

        <div className="tp-dial">
          {device?.mode === "stopwatch" ? null : (
            <span className="tp-step skeleton-quiet">
              <Minus />
            </span>
          )}
          <div className="tp-ring" data-state="ready">
            <svg viewBox="0 0 240 240">
              <circle className="tp-ring__track" cx="120" cy="120" r="110" />
              <circle className="tp-ring__marker" cx="230" cy="120" r="6.8" />
            </svg>
            <div className="tp-ring__face">
              <span className="tp-ring__time" data-long={minutes >= 60}>
                {device ? clock(minutes) : <SkeletonLine width="2.6em" />}
              </span>
              <span className="tp-ring__caption">
                {device?.mode === "stopwatch" ? (
                  "Counts up"
                ) : (
                  <SkeletonLine width="5.5rem" />
                )}
              </span>
            </div>
          </div>
          {device?.mode === "stopwatch" ? null : (
            <span className="tp-step skeleton-quiet">
              <Plus />
            </span>
          )}
        </div>

        <div className="tp-start">
          <div className="tp-start__field">
            <PencilLine aria-hidden="true" />
            <span className="tp-start__input tp-skel-input">
              What will you focus on?
            </span>
          </div>
          <div className="tp-recent">
            <span>Pick up again</span>
            <div>
              {["7.5rem", "8.5rem"].map((width) => (
                <span className="tp-chip" key={width}>
                  <SkeletonLine width={width} />
                </span>
              ))}
            </div>
          </div>
          {device ? (
            <Button
              className="tp-btn tp-btn--primary timer-start-button"
              tabIndex={-1}
              type="button"
            >
              <Play aria-hidden="true" />
              {timerStartLabel(device.mode)}
            </Button>
          ) : (
            <span className="tp-btn tp-btn--primary tp-skel-button">
              <SkeletonLine width="8.5rem" />
            </span>
          )}
        </div>
        <p className="tp-note">Keeps counting if you switch tabs.</p>
      </section>

      <section aria-hidden="true" className="tp-stats">
        {["Focused today", "Sessions", "Longest"].map((label) => (
          <div key={label}>
            <strong>
              <SkeletonLine width="2.6rem" />
            </strong>
            <span>{label}</span>
          </div>
        ))}
      </section>

      <section aria-hidden="true" className="tp-history">
        <div className="tp-section-head">
          <h2>Today&apos;s sessions</h2>
          <span>
            <SkeletonLine width="4rem" />
          </span>
        </div>
        <ul className="tp-history__list">
          {["62%", "48%"].map((width) => (
            <li className="tp-history__row" key={width}>
              <div>
                <p>
                  <SkeletonLine width={width} />
                </p>
                {/* The time sits in this box's own 24px line, as on the page. */}
                <SkeletonLine width="6rem" />
              </div>
              <strong>
                <SkeletonLine width="1.8rem" />
              </strong>
              <span className="tp-again" />
            </li>
          ))}
        </ul>
      </section>

      <section aria-hidden="true" className="gs">
        <div className="gs-entry">
          <span className="gs-entry__icon">
            <Users />
          </span>
          <span className="gs-entry__text">
            <strong>Study together</strong>
            <span>Focus alongside friends, each on your own timer</span>
          </span>
          <ChevronRight className="gs-entry__chevron" />
        </div>
      </section>
    </div>
  )
}
