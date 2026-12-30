"use client"

import { motion, useReducedMotion } from "motion/react"
import { useState, useSyncExternalStore } from "react"

import { useInlineCookieNotice } from "@/features/privacy/ui/cookie-consent-provider"

import { AuthSheet } from "./auth-sheet"
import {
  OnboardingCarousel,
  type CarouselPage,
  type FinishIntent,
  type Origin,
} from "./onboarding-carousel"
import { TodayPreviewArt } from "./today-preview-art"
import { FocusArt, GrowArt } from "./welcome-art"

/** Set once the intro has been seen on this device (demo-only key). */
export const onboardingSeenKey = "traketo.design-lab.onboarding-seen"

const pages: readonly CarouselPage[] = [
  {
    Art: TodayPreviewArt,
    body: "Capture a task in seconds, give it a time, and tick it off when it's done.",
    key: "plan",
    theme: {
      accent: "#2f6bf6",
      accentDeep: "#6d5cff",
      bottom: "#f7f9ff",
      top: "#d9e6ff",
    },
    title: [{ text: "Your day," }, { accent: true, text: "made doable." }],
  },
  {
    Art: FocusArt,
    body: "Start a focus timer on your own, or open a study room and work alongside friends.",
    key: "focus",
    theme: {
      accent: "#6d5cff",
      accentDeep: "#b05cff",
      bottom: "#faf8ff",
      top: "#e6e0ff",
    },
    title: [{ text: "Focus when" }, { accent: true, text: "it matters." }],
  },
  {
    Art: GrowArt,
    body: "Every finished task earns points and keeps your streak alive. Small wins add up.",
    key: "grow",
    theme: {
      accent: "#ff6a3d",
      accentDeep: "#ff9f1c",
      bottom: "#fffaf6",
      top: "#ffe6d6",
    },
    title: [{ text: "Watch your" }, { accent: true, text: "progress grow." }],
  },
]

function subscribe() {
  return () => undefined
}

/**
 * Concept D — the combined flow. First launch: three intro pages, then the
 * sign-in sheet revealed in a circle from the button that was tapped. Every
 * later launch on this device opens straight on the sheet.
 */
export function ConceptFlow() {
  // The cookie notice lives on the sign-in sheet; no banner over the intro.
  useInlineCookieNotice()
  const reduceMotion = useReducedMotion()
  const seenAtLaunch = useSyncExternalStore(
    subscribe,
    () => window.localStorage.getItem(onboardingSeenKey) === "1",
    () => false,
  )
  const [stage, setStage] = useState<"intro" | "sheet" | null>(null)
  // Finishing the intro stores the flag, which flips `seenAtLaunch`; someone
  // who has just watched the intro is still new, not a returning user.
  const [watchedIntro, setWatchedIntro] = useState(false)
  const [reveal, setReveal] = useState<Origin | null>(null)
  const [introBehind, setIntroBehind] = useState(false)
  const current = stage ?? (seenAtLaunch ? "sheet" : "intro")
  const returning = seenAtLaunch && !watchedIntro
  const revealing = reveal !== null && !reduceMotion

  function finishIntro(_intent: FinishIntent, origin: Origin) {
    window.localStorage.setItem(onboardingSeenKey, "1")
    setWatchedIntro(true)
    setReveal(origin)
    // Keep the intro painted underneath until the circle has covered it.
    setIntroBehind(true)
    setStage("sheet")
  }

  function replayIntro() {
    setReveal(null)
    setIntroBehind(false)
    setStage("intro")
  }

  const circle = (radius: string) =>
    `circle(${radius} at ${reveal?.x ?? 0}px ${reveal?.y ?? 0}px)`

  return (
    <div className="wl-edge-to-edge">
      {current === "intro" || introBehind ? (
        <motion.div
          animate={{ opacity: 1 }}
          className="wl-edge-to-edge"
          initial={stage === "intro" ? { opacity: 0 } : false}
          transition={{ duration: 0.3 }}
        >
          <OnboardingCarousel onFinish={finishIntro} pages={pages} />
        </motion.div>
      ) : null}
      {current === "sheet" ? (
        <motion.div
          animate={revealing ? { clipPath: circle("150%") } : { opacity: 1 }}
          className="wl-edge-to-edge"
          data-wl-status="light"
          initial={revealing ? { clipPath: circle("0px") } : false}
          onAnimationComplete={() => setIntroBehind(false)}
          transition={{ duration: 0.65, ease: [0.65, 0, 0.35, 1] }}
        >
          <AuthSheet
            entranceDelay={revealing ? 0.42 : 0.2}
            onReplayIntro={replayIntro}
            returning={returning}
          />
        </motion.div>
      ) : null}
    </div>
  )
}
