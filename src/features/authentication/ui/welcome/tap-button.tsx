"use client"

import type { Route } from "next"
import Link from "next/link"
import { motion, type MotionStyle } from "motion/react"
import {
  useState,
  type MouseEvent,
  type PointerEvent,
  type ReactNode,
} from "react"

import { triggerHaptic } from "@/lib/platform/platform-bridge"
import { cn } from "@/lib/utils"
import { useWelcomeReducedMotion } from "./use-welcome-reduced-motion"

const MotionLink = motion.create(Link)

type Ripple = Readonly<{ id: number; size: number; x: number; y: number }>

type TapButtonProps = Readonly<{
  children: ReactNode
  className?: string
  href?: string
  onClick?: (event: MouseEvent<HTMLElement>) => void
  style?: MotionStyle
  variant: "filled" | "tonal" | "outlined" | "text" | "on-dark"
}>

/**
 * An Android-style button: a press scale, a Material ripple from the touch
 * point and a light haptic tick on devices that support it.
 */
export function TapButton({
  children,
  className,
  href,
  onClick,
  style,
  variant,
}: TapButtonProps) {
  const reduceMotion = useWelcomeReducedMotion()
  const [ripples, setRipples] = useState<readonly Ripple[]>([])

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    triggerHaptic("selection")
    if (reduceMotion) return
    const rect = event.currentTarget.getBoundingClientRect()
    const size = Math.max(rect.width, rect.height) * 2.2
    const ripple = {
      id: performance.now(),
      size,
      x: event.clientX - rect.left - size / 2,
      y: event.clientY - rect.top - size / 2,
    }
    setRipples((current) => [...current, ripple])
    window.setTimeout(
      () =>
        setRipples((current) => current.filter(({ id }) => id !== ripple.id)),
      600,
    )
  }

  const shared = {
    className: cn("wl-button", `wl-button--${variant}`, className),
    onPointerDown,
    ...(style ? { style } : {}),
    transition: { damping: 20, stiffness: 520, type: "spring" as const },
    ...(reduceMotion ? {} : { whileTap: { scale: 0.97 } }),
  }
  const content = (
    <>
      {ripples.map((ripple) => (
        <span
          aria-hidden="true"
          className="wl-ripple"
          key={ripple.id}
          style={{
            height: ripple.size,
            left: ripple.x,
            top: ripple.y,
            width: ripple.size,
          }}
        />
      ))}
      {children}
    </>
  )

  return href ? (
    <MotionLink href={href as Route} {...shared}>
      {content}
    </MotionLink>
  ) : (
    <motion.button onClick={onClick} type="button" {...shared}>
      {content}
    </motion.button>
  )
}
