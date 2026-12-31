"use client"

import "@/app/styles/welcome-flow.css"

import { motion } from "motion/react"
import { useState, useSyncExternalStore } from "react"

import type { GoogleOAuthError } from "@/features/authentication/ui/google-auth-button"
import {
  hasPreferenceStorageConsent,
  onboardingSeenStorageKey,
} from "@/features/privacy/client/optional-browser-storage"
import { useInlineCookieNotice } from "@/features/privacy/ui/cookie-consent-provider"

import {
  OnboardingCarousel,
  type CarouselPage,
  type FinishIntent,
  type Origin,
} from "./onboarding-carousel"
import { TodayPreviewArt } from "./today-preview-art"
import { useWelcomeReducedMotion } from "./use-welcome-reduced-motion"
import { FocusArt, GrowArt } from "./welcome-art"
import { WelcomeSheet, type RegistrationAgreements } from "./welcome-sheet"

const pages: readonly CarouselPage[] = [
  {
    Art: TodayPreviewArt,
    body: "Capture a task in seconds, give it a time, and tick it off when it's done.",
    key: "plan",
    theme: {
      accent: "#2f6bf6",
      accentDeep: "#6d5cff",
      darkAccent: "#9bbcff",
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
      darkAccent: "#c6afff",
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
      darkAccent: "#ffb076",
      bottom: "#fffaf6",
      top: "#ffe6d6",
    },
    title: [{ text: "Watch your" }, { accent: true, text: "progress grow." }],
  },
]

function subscribe() {
  return () => undefined
}

// The return point belongs to the history entry that opened a public page.
// A new visit still follows the visitor's intro and cookie preferences.
function readWelcomeReturn(): { returning: boolean; scrollTop: number } | null {
  const saved = window.history.state?.traketoWelcome
  return typeof saved?.returning === "boolean" &&
    Number.isFinite(saved.scrollTop)
    ? saved
    : null
}

function readSeen() {
  try {
    return window.localStorage.getItem(onboardingSeenStorageKey) === "1"
  } catch {
    return false
  }
}

/** Remembers the intro only when the visitor allowed preference storage. */
function rememberSeen() {
  if (!hasPreferenceStorageConsent()) return
  try {
    window.localStorage.setItem(onboardingSeenStorageKey, "1")
  } catch {
    // Storage can be unavailable (private mode); the intro simply shows again.
  }
}

type WelcomeFlowProps = Readonly<{
  currentUser?: { name: string } | null | undefined
  googleAuthConfigured: boolean
  nextPath: string
  oauthError: GoogleOAuthError
  onSignIn: () => void
  onSignUp: (agreements: RegistrationAgreements) => void
  /** False when the visit is clearly a return (e.g. redirected to sign in). */
  offerIntro: boolean
}>

/**
 * The app's front door. First launch: three intro pages, then the sign-in
 * sheet, revealed in a circle from the button that was tapped. Returning
 * visitors open straight on the sheet; "I already have an account" anywhere
 * goes straight to the sign-in form.
 */
export function WelcomeFlow({
  currentUser,
  googleAuthConfigured,
  nextPath,
  oauthError,
  offerIntro,
  onSignIn,
  onSignUp,
}: WelcomeFlowProps) {
  // The cookie notice lives on the sheet; no banner over these screens.
  useInlineCookieNotice()
  const reduceMotion = useWelcomeReducedMotion()
  const seenBefore = useSyncExternalStore(subscribe, readSeen, () => false)
  const [stage, setStage] = useState<"intro" | "sheet" | null>(null)
  const [watchedIntro, setWatchedIntro] = useState(false)
  const [reveal, setReveal] = useState<Origin | null>(null)
  const [introBehind, setIntroBehind] = useState(false)

  const welcomeReturn = useSyncExternalStore(
    subscribe,
    readWelcomeReturn,
    () => null,
  )
  const current =
    stage ?? (offerIntro && !seenBefore && !welcomeReturn ? "intro" : "sheet")
  const returning =
    welcomeReturn?.returning ?? ((!offerIntro || seenBefore) && !watchedIntro)
  const revealing = reveal !== null && !reduceMotion

  function finishIntro(intent: FinishIntent, origin: Origin) {
    rememberSeen()
    if (intent === "sign-in") {
      onSignIn()
      return
    }
    setWatchedIntro(true)
    setReveal(origin)
    // Keep the intro painted underneath until the circle has covered it.
    setIntroBehind(!reduceMotion)
    setStage("sheet")
  }

  function replayIntro() {
    if (window.history.state?.traketoWelcome) {
      window.history.replaceState(
        { ...window.history.state, traketoWelcome: null },
        "",
      )
    }
    setReveal(null)
    setIntroBehind(false)
    setStage("intro")
  }

  const circle = (radius: string) =>
    `circle(${radius} at ${reveal?.x ?? 0}px ${reveal?.y ?? 0}px)`

  return (
    <main className="wl-live">
      <div className="wl-flow" id="app-device-viewport">
        {current === "intro" || introBehind ? (
          <motion.div
            animate={{ opacity: 1 }}
            aria-hidden={introBehind}
            className="wl-edge-to-edge"
            inert={introBehind}
            initial={
              !reduceMotion && stage === "intro" ? { opacity: 0 } : false
            }
            transition={{ duration: 0.3 }}
          >
            <OnboardingCarousel onFinish={finishIntro} pages={pages} />
          </motion.div>
        ) : null}
        {current === "sheet" ? (
          <motion.div
            animate={revealing ? { clipPath: circle("150%") } : { opacity: 1 }}
            className="wl-edge-to-edge"
            initial={revealing ? { clipPath: circle("0px") } : false}
            onAnimationComplete={() => setIntroBehind(false)}
            transition={{ duration: 0.48, ease: [0.4, 0, 0.2, 1] }}
          >
            <WelcomeSheet
              currentUser={currentUser}
              entranceDelay={revealing ? 0.24 : 0.12}
              googleAuthConfigured={googleAuthConfigured}
              nextPath={nextPath}
              oauthError={oauthError}
              onReplayIntro={replayIntro}
              onSignIn={onSignIn}
              onSignUp={onSignUp}
              returning={returning}
              restoreScroll={welcomeReturn?.scrollTop}
            />
          </motion.div>
        ) : null}
      </div>
    </main>
  )
}
