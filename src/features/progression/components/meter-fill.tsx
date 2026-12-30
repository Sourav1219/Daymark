"use client"

import { motion, useReducedMotion } from "motion/react"

/**
 * The filled part of a progress bar. It grows from empty to its value when the
 * page appears, and glides to a new value when the points change. People who
 * prefer reduced motion get the final width at once.
 *
 * The parent `.progress-meter` supplies the size, colours and shine; this only
 * owns the width, so the CSS width transition is switched off here.
 */
export function MeterFill({ percent }: Readonly<{ percent: number }>) {
  const reduceMotion = useReducedMotion()
  const width = `${Math.max(0, Math.min(100, percent))}%`

  return (
    <motion.span
      animate={{ width }}
      initial={reduceMotion ? false : { width: "0%" }}
      style={{ transition: "none" }}
      transition={
        reduceMotion
          ? { duration: 0 }
          : { damping: 22, mass: 0.9, stiffness: 110, type: "spring" }
      }
    />
  )
}
