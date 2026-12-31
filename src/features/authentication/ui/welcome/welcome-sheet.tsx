"use client"

import Link from "next/link"
import { motion, useAnimationControls } from "motion/react"
import { ArrowRight, Check, Mail } from "lucide-react"
import { useLayoutEffect, useRef, useState, type ReactNode } from "react"

import { BrandIcon } from "@/components/brand/traketo-brand"
import {
  GoogleAuthButton,
  type GoogleOAuthError,
} from "@/features/authentication/ui/google-auth-button"
import { useCookieConsent } from "@/features/privacy/ui/cookie-consent-provider"
import { triggerHaptic } from "@/lib/platform/platform-bridge"

import { SplashBackdrop, SplashHero } from "./splash-hero"
import { TapButton } from "./tap-button"
import { useWelcomeReducedMotion } from "./use-welcome-reduced-motion"

export type RegistrationAgreements = Readonly<{
  privacyNoticeAcknowledged: boolean
  termsAccepted: boolean
}>

function AgreementBox({
  checked,
  children,
  id,
  invalid,
  onChange,
}: Readonly<{
  checked: boolean
  children: ReactNode
  id: string
  invalid: boolean
  onChange: (checked: boolean) => void
}>) {
  return (
    <label
      className="flex cursor-pointer items-start gap-2.5 rounded-xl px-2.5 py-2 transition-colors"
      htmlFor={id}
      style={{
        background: invalid
          ? "var(--night-red-tint, #fff1f1)"
          : "var(--night-raised, #f5f8ff)",
        outline: invalid ? "1.5px solid #f3b4b4" : "none",
      }}
    >
      <span className="relative mt-0.5 grid size-5 shrink-0 place-items-center">
        <input
          aria-invalid={invalid || undefined}
          checked={checked}
          className="peer absolute inset-0 cursor-pointer opacity-0"
          id={id}
          onChange={(event) => {
            onChange(event.target.checked)
            if (event.target.checked) triggerHaptic("selection")
          }}
          type="checkbox"
        />
        <span
          aria-hidden="true"
          className="grid size-5 place-items-center rounded-md border-2 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400"
          style={{
            background: checked ? "var(--wl-blue)" : "var(--night-input, #fff)",
            borderColor: checked
              ? "var(--wl-blue)"
              : "var(--night-edge, #b9c4dc)",
          }}
        >
          {checked ? (
            <Check className="size-3.5 text-white" strokeWidth={3.5} />
          ) : null}
        </span>
      </span>
      <span className="text-[12.5px] leading-snug font-semibold [&_a]:font-extrabold [&_a]:text-[var(--wl-blue-deep)] [&_a]:underline">
        {children}
      </span>
    </label>
  )
}

/**
 * The sign-in screen: the splash with one sheet holding every way in.
 * Signing in never needs anything ticked. Google sign-up needs both
 * agreements on this sheet (the same two the registration form asks for);
 * email sign-up opens the form with whatever was already ticked carried over.
 */
export function WelcomeSheet({
  currentUser,
  entranceDelay = 0.2,
  googleAuthConfigured,
  nextPath,
  oauthError,
  onReplayIntro,
  onSignIn,
  onSignUp,
  returning,
  restoreScroll,
}: Readonly<{
  currentUser?: { name: string } | null | undefined
  entranceDelay?: number
  googleAuthConfigured: boolean
  nextPath: string
  oauthError: GoogleOAuthError
  onReplayIntro: () => void
  onSignIn: () => void
  onSignUp: (agreements: RegistrationAgreements) => void
  returning: boolean
  restoreScroll?: number | undefined
}>) {
  const { openPreferences } = useCookieConsent()
  const reduceMotion = useWelcomeReducedMotion()
  const [termsAccepted, setTermsAccepted] = useState(false)
  const [privacyNoticeAcknowledged, setPrivacyNoticeAcknowledged] =
    useState(false)
  const [needsAgreements, setNeedsAgreements] = useState(false)
  const shake = useAnimationControls()
  const agreed = termsAccepted && privacyNoticeAcknowledged
  const showAgreementError = needsAgreements && !agreed
  const scroller = useRef<HTMLDivElement>(null)
  const sheetBody = useRef<HTMLDivElement>(null)
  const primary = useRef<HTMLDivElement>(null)
  const [heroHeight, setHeroHeight] = useState<number | null>(null)

  // Size the hero to the space left above the sheet's actions (title to the
  // last button), never less than 42% of the screen so the animation keeps
  // room. Re-measured when the screen or the actions change size.
  useLayoutEffect(() => {
    const column = scroller.current
    const actions = primary.current
    if (!column || !actions) return
    const measure = () => {
      const available = column.clientHeight
      const sheetNeeds = actions.offsetHeight + 12 + 18
      setHeroHeight(
        Math.round(Math.max(available * 0.42, available - sheetNeeds)),
      )
    }
    const observer = new ResizeObserver(measure)
    observer.observe(column)
    observer.observe(actions)
    measure()
    return () => observer.disconnect()
  }, [])

  useLayoutEffect(() => {
    if (
      heroHeight !== null &&
      restoreScroll !== undefined &&
      sheetBody.current
    ) {
      sheetBody.current.scrollTop = restoreScroll
    }
  }, [heroHeight, restoreScroll])

  function rememberWelcomePosition() {
    window.history.replaceState(
      {
        ...window.history.state,
        traketoWelcome: {
          returning,
          scrollTop: sheetBody.current?.scrollTop ?? 0,
        },
      },
      "",
    )
  }

  function requireAgreements() {
    setNeedsAgreements(true)
    triggerHaptic("warning")
    if (!reduceMotion) {
      void shake.start({
        transition: { duration: 0.4 },
        x: [0, -8, 8, -6, 6, 0],
      })
    }
  }

  const signIn = (
    <TapButton
      className={returning ? "!min-h-[52px]" : "!min-h-11"}
      onClick={onSignIn}
      variant={returning ? "filled" : "text"}
    >
      I already have an account
    </TapButton>
  )

  const newAccount = (
    <>
      <motion.div animate={shake} className="flex flex-col gap-1.5">
        <AgreementBox
          checked={termsAccepted}
          id="welcome-terms"
          invalid={showAgreementError && !termsAccepted}
          onChange={setTermsAccepted}
        >
          I confirm I am 18 or older and accept the{" "}
          <Link href="/terms" onNavigate={rememberWelcomePosition}>
            Terms of Service
          </Link>
          .
        </AgreementBox>
        <AgreementBox
          checked={privacyNoticeAcknowledged}
          id="welcome-privacy"
          invalid={showAgreementError && !privacyNoticeAcknowledged}
          onChange={setPrivacyNoticeAcknowledged}
        >
          I have read the{" "}
          <Link href="/privacy" onNavigate={rememberWelcomePosition}>
            Privacy Notice
          </Link>
          , including how my account and task data are used.
        </AgreementBox>
      </motion.div>
      {showAgreementError ? (
        <p
          className="m-0 -mt-1 text-[12.5px] font-bold"
          role="alert"
          style={{ color: "var(--night-red, #c2410c)" }}
        >
          Tick both boxes to sign up with Google.
        </p>
      ) : null}
      <GoogleAuthButton
        configured={googleAuthConfigured}
        mode="register"
        nextPath={nextPath}
        oauthError={oauthError}
        onRegistrationAgreementRequired={requireAgreements}
        registrationAllowed={agreed}
      />
      <TapButton
        className="!min-h-[52px]"
        onClick={() => onSignUp({ privacyNoticeAcknowledged, termsAccepted })}
        variant={returning ? "tonal" : "filled"}
      >
        <Mail aria-hidden="true" className="size-5" /> Sign up with email
      </TapButton>
    </>
  )

  const divider = (label: string) => (
    <div className="flex items-center gap-3 py-0.5">
      <span
        className="h-px flex-1"
        style={{ background: "var(--night-edge, #e3e8f2)" }}
      />
      <span
        className="text-[12px] font-bold"
        style={{ color: "var(--wl-muted)" }}
      >
        {label}
      </span>
      <span
        className="h-px flex-1"
        style={{ background: "var(--night-edge, #e3e8f2)" }}
      />
    </div>
  )

  return (
    <motion.div
      animate={{ opacity: 1 }}
      className="absolute inset-0"
      initial={reduceMotion ? false : { opacity: 0 }}
      transition={{ duration: 0.35 }}
    >
      <SplashBackdrop />
      {/* The hero stays put; only the sheet scrolls. The hero takes the
          space the sheet's actions don't need, so the actions end at the
          bottom edge and the footer links are a scroll away inside the sheet. */}
      <div className="absolute inset-0 flex flex-col" ref={scroller}>
        <div
          className="relative flex shrink-0 flex-col"
          style={{
            height: heroHeight ?? "52%",
            paddingTop: "calc(var(--wl-inset-top) + 6px)",
          }}
        >
          <div className="flex shrink-0 items-center px-5 sm:px-6">
            <BrandIcon label="Traketo" size={34} />
          </div>
          <div className="min-h-0 flex-1">
            <SplashHero
              tagline={
                returning
                  ? "Welcome back. Let's shine."
                  : "Small wins. Bright days."
              }
            />
          </div>
        </div>

        <motion.section
          animate={{ y: 0 }}
          aria-labelledby="welcome-sheet-title"
          className="wl-sheet relative z-10 min-h-0 flex-1 overflow-clip rounded-t-[32px] bg-white"
          initial={
            reduceMotion || restoreScroll !== undefined ? false : { y: "100%" }
          }
          style={{
            boxShadow: "0 -12px 40px -20px rgba(10, 30, 90, 0.5)",
          }}
          transition={{
            damping: 30,
            delay: entranceDelay,
            stiffness: 260,
            type: "spring",
          }}
        >
          <div
            ref={sheetBody}
            className="wl-sheet__welcome absolute inset-0 overflow-y-auto overscroll-contain px-6 pt-3 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ paddingBottom: "calc(var(--wl-inset-bottom) + 10px)" }}
          >
            <div className="flex shrink-0 flex-col gap-2.5" ref={primary}>
              <span
                aria-hidden="true"
                className="mx-auto h-1 w-9 shrink-0 rounded-full"
                style={{ background: "var(--night-edge, #d5dceb)" }}
              />
              <h1
                className="wl-display mt-1 !text-[24px]"
                id="welcome-sheet-title"
              >
                {returning ? "Welcome back" : "Create your account"}
              </h1>

              {currentUser ? (
                <TapButton
                  className="!min-h-[52px]"
                  href="/today"
                  variant="filled"
                >
                  Continue as {currentUser.name}
                  <ArrowRight aria-hidden="true" className="size-5" />
                </TapButton>
              ) : null}

              {returning ? (
                <>
                  {signIn}
                  {divider("New to Traketo?")}
                  {newAccount}
                </>
              ) : (
                <>
                  {newAccount}
                  {signIn}
                </>
              )}
            </div>

            <div
              className="mt-5 flex shrink-0 flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px] font-semibold"
              style={{ color: "var(--wl-muted)" }}
            >
              <button
                className="min-h-8 underline"
                onClick={openPreferences}
                type="button"
              >
                Cookie settings
              </button>
              <span aria-hidden="true">·</span>
              <button
                className="min-h-8 underline"
                onClick={onReplayIntro}
                type="button"
              >
                See the intro
              </button>
              <Link
                className="min-h-8 basis-full text-center leading-8 underline"
                href="/contact"
                onNavigate={rememberWelcomePosition}
              >
                Contact support
              </Link>
            </div>
          </div>
          <div id="welcome-cookie-view" />
        </motion.section>
      </div>
    </motion.div>
  )
}
