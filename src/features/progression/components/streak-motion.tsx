import { useId } from "react"
import { flameCore, flameOutline, StreakFlame } from "./streak-flame"
import styles from "./streak-motion.module.css"

type Motion = "rising" | "earned" | "unlit"

export function StreakMotion({ mode }: Readonly<{ mode: Motion }>) {
  const id = useId()
  const earned = mode === "earned"
  return (
    <div aria-hidden="true" className={styles.art} data-motion={mode}>
      {mode === "unlit" ? (
        <StreakFlame streak={0} />
      ) : (
        <>
          <svg viewBox="0 0 24 24" fill="none">
            <defs>
              <linearGradient id={id} x1=".3" y1=".05" x2=".62" y2="1">
                <stop stopColor="#ffae26" />
                <stop offset="1" stopColor="#ff531c" />
              </linearGradient>
              {!earned && (
                <clipPath id={id + "-fill"}>
                  <path
                    className={styles.fill}
                    d="M-40 -5 q6 -3 12 0 t12 0 12 0 12 0 12 0 12 0 12 0 12 0 V28H-40Z"
                  />
                </clipPath>
              )}
            </defs>
            {earned && (
              <>
                <path
                  className={styles.tick}
                  d="M5 12.4 10.1 17.1 19.5 7"
                  pathLength="1"
                  strokeDasharray="1"
                  strokeWidth="3.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <circle
                  className={styles.pulse}
                  cx="12"
                  cy="12"
                  r="15"
                  stroke="#ffb347"
                  strokeWidth=".5"
                />
              </>
            )}
            <g className={styles.flame}>
              {!earned && <path d={flameOutline} fill="#ffdfb1" />}
              <g clipPath={earned ? undefined : "url(#" + id + "-fill)"}>
                <path d={flameOutline} fill={"url(#" + id + ")"} />
                <path className={styles.core} d={flameCore} fill="#ffe176" />
              </g>
            </g>
          </svg>
          <span />
          <span />
          <span />
        </>
      )}
    </div>
  )
}
