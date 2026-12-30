"use client"

import { useLayoutEffect, useRef } from "react"
import { useReducedMotion } from "motion/react"
import { CompanionFigure } from "@/features/authentication/ui/welcome/companion-figure"

import type { CompletionReaction } from "./completion-reaction"
import { playReaction } from "./completion-fox-motion"
import styles from "./completion-fox.module.css"

export function CompletionFox({ reaction }: { reaction: CompletionReaction }) {
  const root = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()

  useLayoutEffect(() => {
    if (root.current && !reduced) return playReaction(root.current, reaction)
  }, [reaction, reduced])

  if (reduced) return null
  return (
    <div
      ref={root}
      className={styles.stage}
      data-reaction={reaction}
      aria-hidden="true"
    >
      <div className={styles.mask}>
        <div className={styles.fox}>
          <CompanionFigure animatedFace />
        </div>
      </div>
      <span className={styles.shadow} />
      {reaction === "hug" && (
        <>
          <Heart className={styles.heart} />
          <Heart className={styles.leftHeart} />
          <Heart className={styles.rightHeart} />
        </>
      )}
      {reaction === "star" && (
        <div className={styles.star}>
          <Star />
        </div>
      )}
      {(reaction === "jump" || reaction === "star") && (
        <>
          <span className={styles.sparkLeft} />
          <span className={styles.sparkRight} />
        </>
      )}
      {reaction === "jump" && <span className={styles.landing} />}
      {reaction === "clap" && <span className={styles.raysLeft} />}
      {(reaction === "wink" || reaction === "clap") && (
        <span className={styles.raysRight} />
      )}
      <span className={styles.leftHand} />
      <span className={styles.rightHand} />
    </div>
  )
}

function Heart({ className }: { className: string | undefined }) {
  return (
    <svg className={className} viewBox="0 0 80 72">
      <path
        d="M40 69Q36 69 30 64C9 48 1 37 1 22C1 1 27-6 40 11C53-6 79 1 79 22C79 37 71 48 50 64Q44 69 40 69"
        fill="#e33c63"
      />
      <path
        d="M40 63Q37 63 31 59C17 49 3 32 3 21C3 1 27-5 40 13C53-5 77 1 77 21C77 32 63 49 49 59Q43 63 40 63"
        fill="#ff5c79"
      />
      <path
        d="M5 24C1 4 26-6 40 13C56-5 75 5 75 19C58 9 49 28 36 33Q10 42 5 24"
        fill="#ff818e"
      />
      <path
        d="M12 21Q14 10 25 11"
        fill="none"
        strokeLinecap="round"
        stroke="#ffded7"
        strokeWidth="5"
      />
    </svg>
  )
}

function Star() {
  return (
    <svg viewBox="0 0 80 80">
      <path
        d="M33 9Q40-4 47 9L55 24L72 27Q86 30 76 40L64 52L66 69Q67 80 56 75L40 67L24 75Q13 80 14 69L16 52L4 40Q-6 30 8 27L25 24Z"
        fill="#f08b18"
      />
      <path
        d="M34 8Q40-3 46 8L55 24L72 27Q84 29 75 38L62 50L64 65Q66 77 55 71L40 63L25 71Q14 77 16 65L18 50L5 38Q-4 29 8 27L25 24Z"
        fill="#ffbd23"
      />
      <path
        d="M34 9Q40-2 46 9L55 24L72 27Q82 29 75 35Q56 30 40 39T12 44L5 37Q-4 29 8 27L25 24Z"
        fill="#ffde50"
      />
      <path
        d="M11 32L28 29Q30 29 32 25L39 12"
        stroke="#fff7b8"
        strokeWidth="5.5"
        strokeLinecap="round"
        fill="none"
      />
    </svg>
  )
}
