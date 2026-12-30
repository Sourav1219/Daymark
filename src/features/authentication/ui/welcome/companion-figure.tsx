import { Check } from "lucide-react"
import { motion, type MotionStyle } from "motion/react"

import face from "./companion-figure.module.css"
import styles from "./splash-hero.module.css"

export function CompanionFigure({
  animatedFace = false,
  celebrating = false,
  gazeStyle = {},
  peeking = false,
  reacting = false,
  waving = false,
}: Readonly<{
  animatedFace?: boolean
  celebrating?: boolean
  gazeStyle?: MotionStyle
  peeking?: boolean
  reacting?: boolean
  waving?: boolean
}>) {
  const eye = reacting ? `${styles.eye} ${face.happyEye}` : styles.eye
  const smile = reacting ? `${styles.smile} ${face.happySmile}` : styles.smile

  return (
    <span
      aria-hidden="true"
      className={styles.figure}
      data-animated-face={animatedFace || undefined}
      data-celebrating={celebrating || undefined}
      data-peeking={peeking || undefined}
      data-waving={waving || undefined}
    >
      {(!peeking || celebrating) && <span className={styles.tail} />}
      {!peeking && (
        <>
          <span className={styles.body} />
          <span className={`${styles.paw} ${styles.leftPaw}`} />
          <span className={`${styles.paw} ${styles.rightPaw}`} />
          <span className={styles.scarf}>
            <Check size={15} strokeWidth={3.6} />
          </span>
        </>
      )}
      <span className={styles.headGroup}>
        <span className={`${styles.ear} ${styles.leftEar}`} />
        <span className={`${styles.ear} ${styles.rightEar}`} />
        <span className={styles.head}>
          <span className={styles.muzzle} />
          <motion.span className={styles.gaze} style={gazeStyle}>
            <span className={styles.eyes}>
              <span className={eye} />
              <span className={eye} />
            </span>
            {animatedFace && (
              <span className={styles.eyes}>
                <span className={`${styles.eye} ${face.happyEye}`} />
                <span className={`${styles.eye} ${face.happyEye}`} />
              </span>
            )}
          </motion.span>
          <span className={styles.nose} />
          <span className={smile} />
          {animatedFace && (
            <span className={`${styles.smile} ${face.happySmile}`} />
          )}
          <span className={styles.blush} />
        </span>
      </span>
      {!peeking && !animatedFace && <span className={styles.wavePaw} />}
    </span>
  )
}
