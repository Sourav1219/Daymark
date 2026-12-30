"use client"

import Link from "next/link"
import { motion, useReducedMotion } from "motion/react"
import { Mail } from "lucide-react"

import { TapButton } from "./tap-button"
import { Mascot } from "./welcome-art"

export function GoogleMark() {
  return (
    <svg aria-hidden="true" className="size-5" viewBox="0 0 48 48">
      <path
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
        fill="#FFC107"
      />
      <path
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
        fill="#FF3D00"
      />
      <path
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
        fill="#4CAF50"
      />
      <path
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
        fill="#1976D2"
      />
    </svg>
  )
}

/**
 * Concept B — a branded splash with a bottom sheet holding every way in.
 * Fewest steps to an account: one tap on Google or email.
 */
export function ConceptSheet() {
  const reduceMotion = useReducedMotion()

  return (
    <div
      className="absolute inset-0 flex flex-col"
      style={{
        background:
          "radial-gradient(28rem 22rem at 20% 10%, #7ea4ff 0%, transparent 60%), radial-gradient(24rem 20rem at 90% 40%, #4f7dff 0%, transparent 55%), linear-gradient(170deg, #3a72ff 0%, #2156e6 55%, #1a46c4 100%)",
      }}
    >
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-8 pt-12 text-center text-white">
        <motion.span
          animate={{ opacity: 1, y: 0 }}
          className="wl-wordmark text-white"
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          transition={{ delay: 0.05, duration: 0.4 }}
        >
          <span
            aria-hidden="true"
            className="wl-wordmark__mark"
            style={{ background: "#fff" }}
          />
          Traketo
        </motion.span>
        <motion.div
          animate={
            reduceMotion
              ? { opacity: 1 }
              : { opacity: 1, scale: 1, y: [0, -10, 0] }
          }
          initial={reduceMotion ? false : { opacity: 0, scale: 0.9 }}
          transition={{
            opacity: { duration: 0.4 },
            scale: { damping: 14, stiffness: 160, type: "spring" },
            y: { duration: 3.4, ease: "easeInOut", repeat: Infinity },
          }}
        >
          {/* A light disc keeps the blue mascot readable on the blue splash. */}
          <span className="relative grid size-60 place-items-center">
            <span
              aria-hidden="true"
              className="absolute inset-0 rounded-full"
              style={{
                background:
                  "radial-gradient(circle, rgba(255,255,255,0.98) 0%, rgba(235,242,255,0.95) 58%, rgba(255,255,255,0.18) 72%, transparent 74%)",
                boxShadow: "0 0 0 14px rgba(255,255,255,0.08)",
              }}
            />
            <span className="relative">
              <Mascot size={250} />
            </span>
          </span>
        </motion.div>
        <motion.p
          animate={{ opacity: 1, y: 0 }}
          className="m-0 max-w-[16rem] text-[17px] leading-snug font-semibold"
          initial={reduceMotion ? false : { opacity: 0, y: 8 }}
          style={{ color: "rgba(255,255,255,0.88)" }}
          transition={{ delay: 0.2, duration: 0.4 }}
        >
          Your day, made doable.
        </motion.p>
      </div>

      <motion.section
        animate={{ y: 0 }}
        aria-labelledby="sheet-title"
        className="relative z-10 flex flex-col gap-3 rounded-t-[32px] bg-white px-6 pt-3 pb-9"
        initial={reduceMotion ? false : { y: "100%" }}
        style={{ boxShadow: "0 -12px 40px -20px rgba(10, 30, 90, 0.5)" }}
        transition={{
          damping: 30,
          delay: 0.35,
          stiffness: 260,
          type: "spring",
        }}
      >
        <span
          aria-hidden="true"
          className="mx-auto mb-2 h-1 w-9 rounded-full"
          style={{ background: "#d5dceb" }}
        />
        <div className="mb-2 flex flex-col gap-1.5">
          <h1 className="wl-display !text-[27px]" id="sheet-title">
            Welcome to Traketo
          </h1>
          <p className="wl-body !text-[15px]">
            Tasks, focus sessions and streaks in one calm place.
          </p>
        </div>
        <TapButton href="/sign-up" variant="outlined">
          <GoogleMark /> Continue with Google
        </TapButton>
        <TapButton href="/sign-up" variant="filled">
          <Mail aria-hidden="true" className="size-5" /> Sign up with email
        </TapButton>
        <TapButton href="/sign-in?mode=login" variant="text">
          I already have an account
        </TapButton>
        <p
          className="m-0 text-center text-[12px] leading-snug"
          style={{ color: "var(--wl-muted)" }}
        >
          By continuing you agree to our{" "}
          <Link className="font-bold underline" href="/terms">
            Terms
          </Link>{" "}
          and{" "}
          <Link className="font-bold underline" href="/privacy">
            Privacy Policy
          </Link>
          .
        </p>
      </motion.section>
    </div>
  )
}
