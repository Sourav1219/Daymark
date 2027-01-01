"use client"

import { useLayoutEffect, useRef } from "react"
import styles from "./rolling-number.module.css"

/** Render the real count immediately. Roll only the places that changed. */
export function RollingNumber({ value }: { value: number }) {
  const previous = useRef(value)
  const root = useRef<HTMLSpanElement>(null)

  useLayoutEffect(() => {
    const from = previous.current
    previous.current = value
    if (
      from === value ||
      !root.current ||
      !Element.prototype.animate ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    )
      return

    const old = String(from)
    const digits = root.current.querySelectorAll<HTMLElement>("[data-digit]")
    const animations: Animation[] = []
    digits.forEach((digit, index) => {
      // Align from the units column, including carries like 99 → 100.
      const place = digits.length - index
      const before = old.at(-place) ?? ""
      // When a leading place disappears (40 → 0), roll the new leading digit.
      const shrinking = index === 0 && old.length > digits.length
      if (!shrinking && before === digit.dataset.digit) return
      digit.dataset.before = before
      const offset = value > from ? "100%" : "-100%"
      digit.style.setProperty("--offset", offset)
      animations.push(
        digit.animate(
          [
            { transform: `translateY(${offset})` },
            { transform: "translateY(0)" },
          ],
          {
            duration: 270,
            delay: Math.min(place - 1, 3) * 22,
            easing: "cubic-bezier(.22,.72,.25,1)",
            fill: "backwards",
          },
        ),
      )
    })
    return () => animations.forEach((animation) => animation.cancel())
  }, [value])

  const text = String(value)
  return (
    <span className={styles.number} ref={root}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" className={styles.reel}>
        {Array.from(text, (digit, index) => (
          <span key={text.length - index} data-digit={digit} />
        ))}
      </span>
    </span>
  )
}
