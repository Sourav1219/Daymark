"use client"

import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
  type PanInfo,
} from "motion/react"
import { ArrowRight } from "lucide-react"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
} from "react"

import { triggerHaptic } from "@/lib/platform/platform-bridge"

import { TapButton } from "./tap-button"
import { FocusArt, GrowArt, PlanArt } from "./welcome-art"

export type OnboardingPage = Readonly<{
  Art: ComponentType<{ active: boolean }>
  body: string
  key: string
  title: string
}>

const defaultPages: readonly OnboardingPage[] = [
  {
    Art: PlanArt,
    body: "Capture a task in seconds, give it a time, and see exactly what today needs.",
    key: "plan",
    title: "Plan your day without the clutter",
  },
  {
    Art: FocusArt,
    body: "Start a focus timer on your own, or open a study room and work alongside friends.",
    key: "focus",
    title: "Focus when it matters",
  },
  {
    Art: GrowArt,
    body: "Every finished task earns points and keeps your streak alive. Small wins add up.",
    key: "grow",
    title: "Watch your progress grow",
  },
]

/**
 * Concept A — a swipeable onboarding pager, the classic first-run screen of
 * an Android app. Swipe or tap Next; the last page offers sign-up.
 *
 * With `onFinish`, Skip, the last button and "I already have an account" all
 * hand over to the caller instead of navigating (used by the combined flow).
 */
export function ConceptPager({
  onFinish,
  pages = defaultPages,
}: Readonly<{
  onFinish?: (intent: "skip" | "start" | "sign-in") => void
  pages?: readonly OnboardingPage[]
}> = {}) {
  const reduceMotion = useReducedMotion()
  const viewport = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [index, setIndex] = useState(0)
  const x = useMotionValue(0)
  const last = pages.length - 1

  useLayoutEffect(() => {
    const element = viewport.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setWidth(entry.contentRect.width)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  useEffect(() => {
    const controls = animate(
      x,
      -index * width,
      reduceMotion
        ? { duration: 0 }
        : { damping: 34, stiffness: 320, type: "spring" },
    )
    return () => controls.stop()
  }, [index, reduceMotion, width, x])

  function goTo(next: number) {
    const clamped = Math.max(0, Math.min(last, next))
    if (clamped !== index) triggerHaptic("selection")
    setIndex(clamped)
    if (clamped === index) {
      animate(x, -index * width, {
        damping: 34,
        stiffness: 320,
        type: "spring",
      })
    }
  }

  function onDragEnd(_: unknown, info: PanInfo) {
    const threshold = width * 0.18
    if (info.offset.x < -threshold || info.velocity.x < -450) goTo(index + 1)
    else if (info.offset.x > threshold || info.velocity.x > 450) goTo(index - 1)
    else goTo(index)
  }

  const page = pages[index] ?? pages[0]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex h-14 items-center justify-between px-5">
        <span className="wl-wordmark">
          <span aria-hidden="true" className="wl-wordmark__mark" />
          Traketo
        </span>
        {index < last ? (
          <button
            className="min-h-12 rounded-full px-3 text-[15px] font-bold"
            onClick={() => (onFinish ? onFinish("skip") : goTo(last))}
            style={{ color: "var(--wl-muted)" }}
            type="button"
          >
            Skip
          </button>
        ) : null}
      </header>

      <div
        aria-label="Introduction"
        aria-roledescription="carousel"
        className="relative min-h-0 flex-1 overflow-hidden"
        ref={viewport}
      >
        <motion.div
          className="flex h-full cursor-grab touch-pan-y active:cursor-grabbing"
          drag="x"
          dragConstraints={{ left: -last * width, right: 0 }}
          dragElastic={0.14}
          onDragEnd={onDragEnd}
          style={{ width: width * pages.length || "300%", x }}
        >
          {pages.map(({ Art, body, key, title }, pageIndex) => (
            <section
              aria-hidden={pageIndex !== index}
              aria-label={`${pageIndex + 1} of ${pages.length}`}
              aria-roledescription="slide"
              className="flex h-full flex-col"
              key={key}
              style={{ width: width || "100%" }}
            >
              <div className="min-h-0 flex-1 overflow-hidden px-6">
                <Art active={pageIndex === index} />
              </div>
              <div className="flex flex-col gap-3 px-7 pb-2">
                <h1 className="wl-display">{title}</h1>
                <p className="wl-body">{body}</p>
              </div>
            </section>
          ))}
        </motion.div>
      </div>

      <div className="flex flex-col gap-3 px-6 pt-5">
        <div
          aria-label={`Page ${index + 1} of ${pages.length}`}
          className="flex justify-center gap-2 pb-2"
          role="group"
        >
          {pages.map(({ key }, dotIndex) => (
            <motion.button
              animate={{
                backgroundColor:
                  dotIndex === index ? "#2f6bf6" : "rgba(47, 107, 246, 0.22)",
                width: dotIndex === index ? 26 : 8,
              }}
              aria-label={`Go to page ${dotIndex + 1}`}
              className="h-2 rounded-full"
              key={key}
              onClick={() => goTo(dotIndex)}
              transition={{ damping: 26, stiffness: 400, type: "spring" }}
              type="button"
            />
          ))}
        </div>
        {index < last ? (
          <TapButton onClick={() => goTo(index + 1)} variant="filled">
            Next <ArrowRight aria-hidden="true" className="size-5" />
          </TapButton>
        ) : (
          <TapButton
            {...(onFinish
              ? { onClick: () => onFinish("start") }
              : { href: "/sign-up" })}
            variant="filled"
          >
            Get started <ArrowRight aria-hidden="true" className="size-5" />
          </TapButton>
        )}
        <TapButton
          {...(onFinish
            ? { onClick: () => onFinish("sign-in") }
            : { href: "/sign-in?mode=login" })}
          variant="text"
        >
          I already have an account
        </TapButton>
      </div>
      <span className="sr-only" aria-live="polite">
        {page?.title}
      </span>
    </div>
  )
}
