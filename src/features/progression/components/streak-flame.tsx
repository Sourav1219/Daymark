"use client"

import { useEffect, useId, useRef } from "react"

export const flameOutline =
  "M9.2 1.55C9.1.72 9.94.21 10.66.63C14.3 2.78 17.33 6.53 17.94 10.76C18.84 9.99 19.22 8.95 19.49 7.89C19.63 7.29 20.31 7.18 20.67 7.73C22.18 10.02 22.51 12.84 22.32 14.88C21.83 20.09 17.75 23.58 12 23.58C5.85 23.58 1.29 19.12 1.66 13.32C1.97 8.48 6.32 6.78 6.91 4.37C8.4 5.46 8.22 8.26 7.83 9.15C10 7.39 9.46 3.91 9.2 1.55Z"
export const flameCore =
  "M12 10.25C11.8 13.26 7.66 14.84 7.66 18.19C7.66 20.46 9.47 22.4 12 22.4S16.39 20.65 16.39 18.05C16.39 15.25 14.25 12.27 12 10.25Z"

export function StreakFlame({ streak }: Readonly<{ streak: number }>) {
  const gradientId = useId()
  const flame = useRef<SVGSVGElement>(null)
  const previous = useRef(streak)
  const lit = streak > 0

  useEffect(() => {
    const increased = streak > previous.current
    previous.current = streak
    if (
      !increased ||
      !window.matchMedia?.("(prefers-reduced-motion: no-preference)").matches
    )
      return

    const ignition = flame.current?.animate?.(
      [
        { transform: "scale(0.8)" },
        { transform: "scale(1.16)" },
        { transform: "scale(1)" },
      ],
      { duration: 320, easing: "ease-out" },
    )
    return () => ignition?.cancel()
  }, [streak])

  return (
    <svg
      ref={flame}
      aria-hidden="true"
      width="16"
      height="16"
      viewBox="0 0 24 24"
    >
      <defs>
        <linearGradient id={gradientId} x1="0.29" y1="0" x2="0.62" y2="1">
          <stop stopColor={lit ? "#ff9822" : "#b9c5da"} />
          <stop offset="1" stopColor={lit ? "#f14b12" : "#8e9eb8"} />
        </linearGradient>
      </defs>
      <path d={flameOutline} fill={`url(#${gradientId})`} />
      <path d={flameCore} fill={lit ? "#ffdf58" : "#f5f8ff"} />
    </svg>
  )
}
