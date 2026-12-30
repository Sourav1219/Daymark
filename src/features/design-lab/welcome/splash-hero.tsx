"use client"

import { motion, useReducedMotion } from "motion/react"

import { AppIcon } from "./brand-mark"
import { FitToSpace } from "./onboarding-carousel"
import {
  SplashConstellation,
  sceneHeight,
  sceneWidth,
} from "./splash-constellation"

/** Fine film grain, so the gradient reads as a surface rather than flat colour. */
const grain =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='160' height='160'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.9' numOctaves='2' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)' opacity='0.55'/%3E%3C/svg%3E\")"

/** Deep blue canvas with slowly drifting aurora light and grain. */
export function SplashBackdrop() {
  const reduceMotion = useReducedMotion()
  const drift = (x: number[], y: number[], duration: number) =>
    reduceMotion
      ? {}
      : {
          animate: { x, y },
          transition: {
            duration,
            ease: "easeInOut" as const,
            repeat: Infinity,
            repeatType: "mirror" as const,
          },
        }

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden"
      style={{
        background:
          "linear-gradient(175deg, #2d63ff 0%, #1d47d6 48%, #142f9e 100%)",
      }}
    >
      <motion.span
        className="absolute -top-28 -left-24 size-[26rem] rounded-full blur-3xl"
        style={{ background: "#58a6ff", opacity: 0.55 }}
        {...drift([0, 40], [0, 30], 11)}
      />
      <motion.span
        className="absolute top-24 -right-32 size-[24rem] rounded-full blur-3xl"
        style={{ background: "#8b6dff", opacity: 0.45 }}
        {...drift([0, -36], [0, 40], 13)}
      />
      <motion.span
        className="absolute top-[38%] left-1/4 size-[18rem] rounded-full blur-3xl"
        style={{ background: "#36e0ff", opacity: 0.18 }}
        {...drift([0, 30], [0, -24], 9)}
      />
      {/* Faint dot grid that fades out from the centre. */}
      <span
        className="absolute inset-0"
        style={{
          backgroundImage:
            "radial-gradient(rgba(255,255,255,0.16) 1px, transparent 1.2px)",
          backgroundSize: "22px 22px",
          maskImage:
            "radial-gradient(60% 45% at 50% 32%, black 0%, transparent 100%)",
          WebkitMaskImage:
            "radial-gradient(60% 45% at 50% 32%, black 0%, transparent 100%)",
        }}
      />
      <span
        className="absolute inset-0 mix-blend-overlay"
        style={{ backgroundImage: grain, opacity: 0.35 }}
      />
    </div>
  )
}

/** Natural size of the hero before it is scaled to fit. */
const heroWidth = sceneWidth
const heroHeight = sceneHeight + 104

/**
 * The splash's centrepiece: the still logo at the top, the constellation of
 * progress in the middle and a short line under it.
 */
export function SplashHero({
  delay = 0,
  tagline,
}: Readonly<{ delay?: number; tagline: string }>) {
  const reduceMotion = useReducedMotion()

  return (
    <FitToSpace height={heroHeight} maxScale={1.2} width={heroWidth}>
      <div className="flex h-full w-full flex-col items-center text-white">
        <div className="flex items-center gap-2.5">
          <AppIcon size={34} />
          <span className="font-[family-name:var(--font-baloo)] text-[26px] leading-none font-extrabold tracking-[-0.01em]">
            Traketo
          </span>
        </div>
        <motion.div
          animate={{ opacity: 1, scale: 1 }}
          className="mt-2"
          initial={reduceMotion ? false : { opacity: 0, scale: 0.92 }}
          transition={{ delay, duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
        >
          <SplashConstellation delay={delay + 0.4} />
        </motion.div>
        <motion.p
          animate={{ filter: "blur(0px)", opacity: 1, y: 0 }}
          className="m-0 font-[family-name:var(--font-baloo)] text-[24px] leading-tight font-extrabold tracking-[-0.01em]"
          initial={
            reduceMotion ? false : { filter: "blur(6px)", opacity: 0, y: 10 }
          }
          transition={{ delay: delay + 0.5, duration: 0.6 }}
        >
          {tagline}
        </motion.p>
      </div>
    </FitToSpace>
  )
}
