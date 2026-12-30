"use client"

import { motion, useReducedMotion } from "motion/react"
import { useId } from "react"

/**
 * Traketo's mark as vector art: the crystal arch with the gold star from the
 * app icon. Crisp at any size, and it can draw itself in.
 */
export function BrandMark({
  animated = false,
  delay = 0,
  size,
}: Readonly<{ animated?: boolean; delay?: number; size: number }>) {
  const reduceMotion = useReducedMotion()
  const id = useId().replace(/:/g, "")
  const play = animated && !reduceMotion
  const draw = (extra = 0) =>
    play
      ? {
          animate: { opacity: 1, pathLength: 1 },
          initial: { opacity: 0, pathLength: 0 },
          transition: {
            delay: delay + extra,
            duration: 0.9,
            ease: [0.65, 0, 0.35, 1] as const,
          },
        }
      : {}

  const left = "M56 16 L25 45 L25 84 L13 99"
  const right = "M64 16 L95 45 L95 84 L109 102"

  return (
    <svg aria-hidden="true" height={size} viewBox="0 0 120 120" width={size}>
      <defs>
        <linearGradient id={`${id}-arch`} x1="0" x2="0.4" y1="0" y2="1">
          <stop offset="0%" stopColor="#7fd3ff" />
          <stop offset="55%" stopColor="#3b8bff" />
          <stop offset="100%" stopColor="#1f4fff" />
        </linearGradient>
        <radialGradient id={`${id}-star`} cx="50%" cy="45%" r="60%">
          <stop offset="0%" stopColor="#fff6c9" />
          <stop offset="55%" stopColor="#ffd24a" />
          <stop offset="100%" stopColor="#ff9f1c" />
        </radialGradient>
        <filter height="200%" id={`${id}-glow`} width="200%" x="-50%" y="-50%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>

      {/* Arch: a thick crystal stroke with a bright facet down its middle. */}
      {[left, right].map((d, index) => (
        <g key={d}>
          <motion.path
            d={d}
            fill="none"
            stroke={`url(#${id}-arch)`}
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="13"
            {...draw(index * 0.08)}
          />
          <motion.path
            d={d}
            fill="none"
            opacity="0.55"
            stroke="#d9f1ff"
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth="2.6"
            {...draw(0.18 + index * 0.08)}
          />
        </g>
      ))}

      {/* Star with a soft glow that keeps twinkling. */}
      <motion.g
        animate={
          play
            ? { opacity: 1, rotate: 0, scale: [1, 1.12, 1] }
            : { opacity: 1, rotate: 0, scale: 1 }
        }
        initial={play ? { opacity: 0, rotate: -60, scale: 0 } : false}
        style={{ originX: "60px", originY: "60px", transformBox: "view-box" }}
        transition={
          play
            ? {
                opacity: { delay: delay + 0.75, duration: 0.2 },
                rotate: {
                  damping: 12,
                  delay: delay + 0.75,
                  stiffness: 180,
                  type: "spring",
                },
                scale: {
                  delay: delay + 1.1,
                  duration: 2.6,
                  ease: "easeInOut",
                  repeat: Infinity,
                },
              }
            : { duration: 0 }
        }
      >
        <path
          d="M60 40 C61.6 53 64 56.4 77 58 C64 59.6 61.6 63 60 76 C58.4 63 56 59.6 43 58 C56 56.4 58.4 53 60 40 Z"
          fill="#ffc83d"
          filter={`url(#${id}-glow)`}
          opacity="0.75"
        />
        <path
          d="M60 40 C61.6 53 64 56.4 77 58 C64 59.6 61.6 63 60 76 C58.4 63 56 59.6 43 58 C56 56.4 58.4 53 60 40 Z"
          fill={`url(#${id}-star)`}
        />
      </motion.g>
    </svg>
  )
}

/**
 * The mark on its dark app-icon tile, with a glass edge, a glow and an
 * occasional light sweep. `size` is the tile's edge length in pixels.
 */
export function AppIcon({
  animated = false,
  delay = 0,
  size,
}: Readonly<{ animated?: boolean; delay?: number; size: number }>) {
  const reduceMotion = useReducedMotion()
  const play = animated && !reduceMotion

  return (
    <motion.span
      animate={{ opacity: 1, scale: 1 }}
      className="relative grid shrink-0 place-items-center overflow-hidden"
      initial={play ? { opacity: 0, scale: 0.6 } : false}
      style={{
        background:
          "radial-gradient(120% 90% at 30% 15%, #1a2f72 0%, #0b1640 55%, #050a22 100%)",
        borderRadius: size * 0.3,
        boxShadow: `inset 0 1px 0 rgba(255,255,255,0.28), inset 0 0 0 1px rgba(255,255,255,0.08)${
          size > 60
            ? ", 0 30px 60px -22px rgba(2, 8, 40, 0.75), 0 0 70px rgba(90, 160, 255, 0.45)"
            : ", 0 4px 10px -4px rgba(2, 8, 40, 0.5)"
        }`,
        height: size,
        width: size,
      }}
      transition={{ damping: 14, delay, stiffness: 180, type: "spring" }}
    >
      <BrandMark
        animated={animated}
        delay={delay + 0.15}
        size={Math.round(size * 0.78)}
      />
      {play ? (
        <motion.span
          animate={{ x: ["-140%", "140%"] }}
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-1/2 -skew-x-12"
          style={{
            background:
              "linear-gradient(90deg, transparent, rgba(255,255,255,0.22), transparent)",
          }}
          transition={{
            delay: delay + 1.6,
            duration: 1.1,
            ease: "easeInOut",
            repeat: Infinity,
            repeatDelay: 3.2,
          }}
        />
      ) : null}
    </motion.span>
  )
}
