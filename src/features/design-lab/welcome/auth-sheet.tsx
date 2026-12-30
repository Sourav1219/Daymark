"use client"

import type { Route } from "next"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { motion, useAnimationControls, useReducedMotion } from "motion/react"
import { Check, Cookie, Mail } from "lucide-react"
import { useId, useState } from "react"

import {
  useCookieConsent,
  useInlineCookieNotice,
} from "@/features/privacy/ui/cookie-consent-provider"
import { triggerHaptic } from "@/lib/platform/platform-bridge"

import { GoogleMark } from "./concept-sheet"
import { SplashBackdrop, SplashHero } from "./splash-hero"
import { TapButton } from "./tap-button"

/**
 * The sign-in screen of the combined flow: a branded splash with one sheet
 * holding every way in. Creating an account needs the terms box ticked on
 * this same sheet, so Google is one tap away; signing in never does. The
 * cookie notice is a quiet line here instead of a banner over the buttons.
 */
export function AuthSheet({
  entranceDelay = 0.2,
  onReplayIntro,
  returning,
}: Readonly<{
  entranceDelay?: number
  onReplayIntro: () => void
  returning: boolean
}>) {
  useInlineCookieNotice()
  const { openPreferences } = useCookieConsent()
  const router = useRouter()
  const reduceMotion = useReducedMotion()
  const consentId = useId()
  const [accepted, setAccepted] = useState(false)
  const [needsConsent, setNeedsConsent] = useState(false)
  const shake = useAnimationControls()

  function createAccount(href: string) {
    if (!accepted) {
      setNeedsConsent(true)
      triggerHaptic("warning")
      if (!reduceMotion) {
        void shake.start({
          transition: { duration: 0.4 },
          x: [0, -8, 8, -6, 6, 0],
        })
      }
      return
    }
    router.push(href as Route)
  }

  return (
    <motion.div
      animate={{ opacity: 1 }}
      className="absolute inset-0 flex flex-col"
      initial={reduceMotion ? false : { opacity: 0 }}
      transition={{ duration: 0.35 }}
    >
      <SplashBackdrop />
      <div
        className="relative min-h-0 flex-1 px-6"
        style={{ paddingTop: "calc(var(--wl-inset-top) + 10px)" }}
      >
        <SplashHero
          delay={Math.max(0, entranceDelay - 0.25)}
          tagline={
            returning
              ? "Welcome back. Let's shine."
              : "Small wins. Bright days."
          }
        />
      </div>

      <motion.section
        animate={{ y: 0 }}
        aria-labelledby="auth-sheet-title"
        className="relative z-10 flex flex-col gap-3 rounded-t-[32px] bg-white px-6 pt-3"
        style={{
          paddingBottom: "calc(var(--wl-inset-bottom) + 10px)",
          boxShadow: "0 -12px 40px -20px rgba(10, 30, 90, 0.5)",
        }}
        initial={reduceMotion ? false : { y: "100%" }}
        transition={{
          damping: 30,
          delay: entranceDelay,
          stiffness: 260,
          type: "spring",
        }}
      >
        <span
          aria-hidden="true"
          className="mx-auto mb-1 h-1 w-9 rounded-full"
          style={{ background: "#d5dceb" }}
        />
        <h1 className="wl-display !text-[26px]" id="auth-sheet-title">
          {returning ? "Welcome back" : "Create your account"}
        </h1>

        {returning ? (
          <>
            <TapButton
              href="/sign-in?mode=login"
              variant={returning ? "filled" : "tonal"}
            >
              I already have an account
            </TapButton>

            <div className="flex items-center gap-3 py-0.5">
              <span className="h-px flex-1" style={{ background: "#e3e8f2" }} />
              <span
                className="text-[12px] font-bold"
                style={{ color: "var(--wl-muted)" }}
              >
                New to Traketo?
              </span>
              <span className="h-px flex-1" style={{ background: "#e3e8f2" }} />
            </div>

            <motion.label
              animate={shake}
              className="flex cursor-pointer items-start gap-3 rounded-2xl p-2.5 transition-colors"
              htmlFor={consentId}
              style={{
                background: needsConsent && !accepted ? "#fff1f1" : "#f5f8ff",
                outline:
                  needsConsent && !accepted ? "1.5px solid #f3b4b4" : "none",
              }}
            >
              <span className="relative mt-0.5 grid size-5 shrink-0 place-items-center">
                <input
                  checked={accepted}
                  className="peer absolute inset-0 cursor-pointer opacity-0"
                  id={consentId}
                  onChange={(event) => {
                    setAccepted(event.target.checked)
                    if (event.target.checked) triggerHaptic("selection")
                  }}
                  type="checkbox"
                />
                <span
                  aria-hidden="true"
                  className="grid size-5 place-items-center rounded-md border-2 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400"
                  style={{
                    background: accepted ? "var(--wl-blue)" : "#fff",
                    borderColor: accepted ? "var(--wl-blue)" : "#b9c4dc",
                  }}
                >
                  {accepted ? (
                    <Check className="size-3.5 text-white" strokeWidth={3.5} />
                  ) : null}
                </span>
              </span>
              <span
                className="text-[13px] leading-snug font-semibold"
                style={{ color: "var(--wl-ink)" }}
              >
                I&apos;m 18 or older and accept the{" "}
                <Link
                  className="font-extrabold underline"
                  href="/terms"
                  style={{ color: "var(--wl-blue-deep)" }}
                >
                  Terms
                </Link>{" "}
                and{" "}
                <Link
                  className="font-extrabold underline"
                  href="/privacy"
                  style={{ color: "var(--wl-blue-deep)" }}
                >
                  Privacy Notice
                </Link>
                .
              </span>
            </motion.label>
            {needsConsent && !accepted ? (
              <p
                className="-mt-1 m-0 text-[12.5px] font-bold"
                role="alert"
                style={{ color: "#c2410c" }}
              >
                Tick the box to create an account.
              </p>
            ) : null}

            <TapButton
              onClick={() => createAccount("/sign-up")}
              variant="outlined"
            >
              <GoogleMark /> Continue with Google
            </TapButton>
            <TapButton
              onClick={() => createAccount("/sign-up")}
              variant={returning ? "tonal" : "filled"}
            >
              <Mail aria-hidden="true" className="size-5" /> Sign up with email
            </TapButton>
          </>
        ) : (
          <>
            <motion.label
              animate={shake}
              className="flex cursor-pointer items-start gap-3 rounded-2xl p-2.5 transition-colors"
              htmlFor={consentId}
              style={{
                background: needsConsent && !accepted ? "#fff1f1" : "#f5f8ff",
                outline:
                  needsConsent && !accepted ? "1.5px solid #f3b4b4" : "none",
              }}
            >
              <span className="relative mt-0.5 grid size-5 shrink-0 place-items-center">
                <input
                  checked={accepted}
                  className="peer absolute inset-0 cursor-pointer opacity-0"
                  id={consentId}
                  onChange={(event) => {
                    setAccepted(event.target.checked)
                    if (event.target.checked) triggerHaptic("selection")
                  }}
                  type="checkbox"
                />
                <span
                  aria-hidden="true"
                  className="grid size-5 place-items-center rounded-md border-2 transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400"
                  style={{
                    background: accepted ? "var(--wl-blue)" : "#fff",
                    borderColor: accepted ? "var(--wl-blue)" : "#b9c4dc",
                  }}
                >
                  {accepted ? (
                    <Check className="size-3.5 text-white" strokeWidth={3.5} />
                  ) : null}
                </span>
              </span>
              <span
                className="text-[13px] leading-snug font-semibold"
                style={{ color: "var(--wl-ink)" }}
              >
                I&apos;m 18 or older and accept the{" "}
                <Link
                  className="font-extrabold underline"
                  href="/terms"
                  style={{ color: "var(--wl-blue-deep)" }}
                >
                  Terms
                </Link>{" "}
                and{" "}
                <Link
                  className="font-extrabold underline"
                  href="/privacy"
                  style={{ color: "var(--wl-blue-deep)" }}
                >
                  Privacy Notice
                </Link>
                .
              </span>
            </motion.label>
            {needsConsent && !accepted ? (
              <p
                className="-mt-1 m-0 text-[12.5px] font-bold"
                role="alert"
                style={{ color: "#c2410c" }}
              >
                Tick the box to create an account.
              </p>
            ) : null}

            <TapButton
              onClick={() => createAccount("/sign-up")}
              variant="outlined"
            >
              <GoogleMark /> Continue with Google
            </TapButton>
            <TapButton
              onClick={() => createAccount("/sign-up")}
              variant={returning ? "tonal" : "filled"}
            >
              <Mail aria-hidden="true" className="size-5" /> Sign up with email
            </TapButton>

            <div className="flex items-center gap-3 py-0.5">
              <span className="h-px flex-1" style={{ background: "#e3e8f2" }} />
              <span
                className="text-[12px] font-bold"
                style={{ color: "var(--wl-muted)" }}
              >
                Already have an account?
              </span>
              <span className="h-px flex-1" style={{ background: "#e3e8f2" }} />
            </div>

            <TapButton href="/sign-in?mode=login" variant="text">
              I already have an account
            </TapButton>
          </>
        )}
        <div
          className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-1 text-[12px] font-semibold"
          style={{ color: "var(--wl-muted)" }}
        >
          <button
            className="inline-flex min-h-8 items-center gap-1.5"
            onClick={openPreferences}
            type="button"
          >
            <Cookie aria-hidden="true" className="size-3.5" />
            Essential cookies only · <span className="underline">Settings</span>
          </button>
          <button
            className="min-h-8 underline"
            onClick={onReplayIntro}
            type="button"
          >
            See the intro
          </button>
        </div>
      </motion.section>
    </motion.div>
  )
}
