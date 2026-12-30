"use client"

import { motion } from "motion/react"

import { CompanionFigure } from "./companion-figure"
import { FitToSpace } from "./onboarding-carousel"
import styles from "./splash-hero.module.css"
import { useSplashCompanion } from "./use-splash-companion"
import { useWelcomeReducedMotion } from "./use-welcome-reduced-motion"

export function SplashBackdrop() {
  return <div aria-hidden="true" className={styles.backdrop} />
}

export function SplashHero({ tagline }: Readonly<{ tagline: string }>) {
  const reduceMotion = useWelcomeReducedMotion()
  const { companionMotion, gazeStyle, interactions, react, reacting } =
    useSplashCompanion(reduceMotion)

  return (
    <div className={styles.hero}>
      <div className={styles.stage}>
        <FitToSpace height={214} maxScale={1.12} width={228}>
          <button
            {...interactions}
            aria-label="Play with the Traketo fox"
            className={styles.foxButton}
            data-reacting={reacting ? "true" : undefined}
            onClick={react}
            type="button"
          >
            <span aria-hidden="true" className={styles.shadow} />
            <motion.span
              animate={companionMotion}
              className={styles.pose}
              initial={false}
            >
              <CompanionFigure gazeStyle={gazeStyle} reacting={reacting} />
            </motion.span>
          </button>
        </FitToSpace>
      </div>
      <p className={styles.tagline}>{tagline}</p>
    </div>
  )
}
