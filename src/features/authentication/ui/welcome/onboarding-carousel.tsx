"use client"

import {
  AnimatePresence,
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  useTransform,
  type MotionValue,
  type PanInfo,
} from "motion/react"
import { ArrowRight, ChevronsRight } from "lucide-react"
import Link from "next/link"
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type MouseEvent,
  type ReactNode,
} from "react"

import { BrandLockup } from "@/components/brand/traketo-brand"
import { triggerHaptic } from "@/lib/platform/platform-bridge"

import { TapButton } from "./tap-button"
import { useWelcomeReducedMotion } from "./use-welcome-reduced-motion"

export type CarouselTheme = Readonly<{
  /** Illustration lighting and headline colors. */
  accent: string
  /** Darker partner used for gradient text. */
  accentDeep: string
  darkAccent?: string
  /** Background gradient, top to bottom. */
  bottom: string
  top: string
}>

export type CarouselPage = Readonly<{
  Art: ComponentType<{ active: boolean }>
  body: string
  key: string
  theme: CarouselTheme
  title: readonly Readonly<{ accent?: boolean; text: string }>[]
}>

export type FinishIntent = "sign-in" | "skip" | "start"
export type Origin = Readonly<{ x: number; y: number }>

/** How long each page stays before the intro moves on by itself. */
export const AUTO_ADVANCE_MS = 5000

/** Natural size the illustrations are designed at; scaled to fit. */
const artWidth = 320
const artHeight = 320

/** Scales its children down (or slightly up) to fit the space it gets. */
export function FitToSpace({
  children,
  height = artHeight,
  maxScale = 1.1,
  width = artWidth,
}: Readonly<{
  children: ReactNode
  height?: number
  maxScale?: number
  width?: number
}>) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  useLayoutEffect(() => {
    const element = box.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { height: boxHeight, width: boxWidth } = entry.contentRect
      setScale(
        Math.max(0.4, Math.min(maxScale, boxWidth / width, boxHeight / height)),
      )
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [height, maxScale, width])

  return (
    <div className="relative h-full w-full" ref={box}>
      <div
        className="absolute top-1/2 left-1/2"
        style={{
          height,
          transform: `translate(-50%, -50%) scale(${scale})`,
          width,
        }}
      >
        {children}
      </div>
    </div>
  )
}

const wordVariants = {
  hidden: { opacity: 0, y: 9 },
  shown: { opacity: 1, y: 0 },
}

function Title({
  active,
  isPrimary,
  page,
}: Readonly<{ active: boolean; isPrimary: boolean; page: CarouselPage }>) {
  const reduceMotion = useWelcomeReducedMotion()
  let wordIndex = 0
  const Heading = isPrimary ? "h1" : "h2"

  return (
    <Heading
      aria-label={page.title.map((segment) => segment.text).join(" ")}
      className="wl-display !text-[34px]"
      style={{ color: "var(--wl-ink)" }}
    >
      {page.title.map((segment, segmentIndex) => (
        <span aria-hidden="true" className="block" key={segmentIndex}>
          {segment.text.split(" ").map((word, wordInSegment) => {
            const delay = reduceMotion ? 0 : 0.08 + wordIndex++ * 0.06
            return (
              <Fragment key={`${segmentIndex}-${wordInSegment}`}>
                {wordInSegment > 0 ? " " : null}
                <motion.span
                  animate={active || reduceMotion ? "shown" : "hidden"}
                  className="inline-block"
                  initial={reduceMotion ? false : "hidden"}
                  style={
                    segment.accent
                      ? {
                          backgroundClip: "text",
                          backgroundImage: `linear-gradient(100deg, var(--wl-title-accent, ${page.theme.accent}), var(--wl-title-accent, ${page.theme.accentDeep}))`,
                          color: "transparent",
                          WebkitBackgroundClip: "text",
                        }
                      : {}
                  }
                  transition={{
                    delay: active ? delay : 0,
                    duration: reduceMotion ? 0 : active ? 0.56 : 0.16,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  variants={wordVariants}
                >
                  {word}
                </motion.span>
              </Fragment>
            )
          })}
        </span>
      ))}
    </Heading>
  )
}

function Slide({
  active,
  index,
  page,
  progress,
  width,
}: Readonly<{
  active: boolean
  index: number
  page: CarouselPage
  progress: MotionValue<number>
  width: number
}>) {
  const reduceMotion = useWelcomeReducedMotion()
  // -1 = one page to the left, 0 = centred, 1 = one page to the right.
  const offset = useTransform(progress, (value) => index - value)
  // The art trails the finger (depth); the text leads and fades.
  const artX = useTransform(
    offset,
    [-1, 0, 1],
    [width * 0.42, 0, -width * 0.42],
  )
  const artScale = useTransform(offset, [-1, 0, 1], [0.86, 1, 0.86])
  const artOpacity = useTransform(
    offset,
    [-1, -0.6, 0, 0.6, 1],
    [0, 0.6, 1, 0.6, 0],
  )
  const textX = useTransform(
    offset,
    [-1, 0, 1],
    [-width * 0.12, 0, width * 0.12],
  )
  const textOpacity = useTransform(offset, [-0.7, 0, 0.7], [0, 1, 0])
  const { Art } = page

  return (
    <section
      aria-hidden={!active}
      aria-label={`${index + 1} of 3`}
      aria-roledescription="slide"
      className="wl-slide flex h-full shrink-0 flex-col"
      style={
        {
          width: width || "100%",
          "--slide-accent": page.theme.darkAccent,
        } as React.CSSProperties
      }
    >
      <motion.div
        className="min-h-0 flex-1 px-4"
        style={{
          color: "var(--wl-ink)",
          opacity: artOpacity,
          scale: artScale,
          x: artX,
        }}
      >
        <FitToSpace>
          <Art active={active} />
        </FitToSpace>
      </motion.div>
      <motion.div
        className="flex min-h-[148px] flex-col gap-3 px-7 pt-2"
        style={{ opacity: textOpacity, x: textX }}
      >
        <Title active={active} isPrimary={index === 0} page={page} />
        <motion.p
          className="wl-body"
          initial={active && !reduceMotion ? { opacity: 0, y: 5 } : false}
          animate={{ opacity: active ? 1 : 0.55, y: active ? 0 : 4 }}
          transition={{ duration: reduceMotion ? 0 : 0.32, ease: "easeOut" }}
        >
          {page.body}
        </motion.p>
      </motion.div>
    </section>
  )
}

function Dot({
  fill,
  filling,
  index,
  onSelect,
  passed,
  progress,
}: Readonly<{
  /** 0 to 1: how far through its time the current page is. */
  fill: MotionValue<number>
  /** True for the current page's segment while the intro advances by itself. */
  filling: boolean
  index: number
  onSelect: () => void
  passed: boolean
  progress: MotionValue<number>
}>) {
  const distance = useTransform(progress, (value) =>
    Math.min(1, Math.abs(value - index)),
  )
  const opacity = useTransform(distance, [0, 1], [1, passed ? 0.55 : 0.22])

  return (
    <button
      aria-label={`Go to page ${index + 1}`}
      className="wl-dot relative flex h-11 w-9 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-[color:var(--wl-blue)]"
      onClick={onSelect}
      type="button"
    >
      <span className="relative block h-1.5 w-full overflow-hidden rounded-full">
        {/* Sleek segmented capsule bar: cohesive visually while giving each
            button a comfortable 36x44px hit target (passes WCAG & Lighthouse). */}
        <motion.span
          aria-hidden="true"
          className="absolute inset-0 rounded-full"
          style={{
            background: "currentColor",
            opacity: filling ? 0.24 : opacity,
          }}
        />
        {filling ? (
          <motion.span
            aria-hidden="true"
            className="absolute inset-0 origin-left rounded-full"
            style={{ background: "currentColor", scaleX: fill }}
          />
        ) : null}
      </span>
    </button>
  )
}

function originOf(event: MouseEvent<HTMLElement>, root: HTMLElement | null) {
  const target = event.currentTarget.getBoundingClientRect()
  const frame = root?.getBoundingClientRect()
  return {
    x: target.left + target.width / 2 - (frame?.left ?? 0),
    y: target.top + target.height / 2 - (frame?.top ?? 0),
  }
}

/**
 * Full-bleed onboarding: one continuous canvas whose colours blend as you
 * swipe, art that trails the finger, titles that reveal word by word and an
 * indicator that stretches with the drag.
 */
export function OnboardingCarousel({
  onFinish,
  pages,
}: Readonly<{
  onFinish: (intent: FinishIntent, origin: Origin) => void
  pages: readonly CarouselPage[]
}>) {
  const reduceMotion = useWelcomeReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [index, setIndex] = useState(0)
  // The intro moves on by itself until the visitor takes over (swipe, dot,
  // Continue); holding a finger on it, or leaving the app, only pauses it.
  const [autoAdvance, setAutoAdvance] = useState(true)
  const [held, setHeld] = useState(false)
  const [hidden, setHidden] = useState(false)
  const [focused, setFocused] = useState(false)
  const fill = useMotionValue(0)
  const timer = useRef<ReturnType<typeof animate> | null>(null)
  const x = useMotionValue(0)
  const last = pages.length - 1
  const advancing = autoAdvance && !reduceMotion && index < last
  const steps = pages.map((_, step) => step)

  const progress = useTransform(x, (value) => (width ? -value / width : 0))
  const top = useTransform(
    progress,
    steps,
    pages.map((page) => page.theme.top),
  )
  const bottom = useTransform(
    progress,
    steps,
    pages.map((page) => page.theme.bottom),
  )
  const accent = useTransform(
    progress,
    steps,
    pages.map((page) => page.theme.accent),
  )
  const background = useMotionTemplate`radial-gradient(120% 70% at 50% 18%, var(--night-panel, ${top}) 0%, var(--night-base, ${bottom}) 72%)`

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
        : { damping: 30, mass: 0.9, stiffness: 260, type: "spring" },
    )
    return () => controls.stop()
  }, [index, reduceMotion, width, x])

  useEffect(() => {
    const update = () => setHidden(document.visibilityState === "hidden")
    update()
    document.addEventListener("visibilitychange", update)
    return () => document.removeEventListener("visibilitychange", update)
  }, [])

  // Fill the current dot over the page's time, then move to the next page.
  useEffect(() => {
    if (!advancing || !width) return
    fill.set(0)
    const controls = animate(fill, 1, {
      duration: AUTO_ADVANCE_MS / 1000,
      ease: "linear",
      onComplete: () => setIndex((current) => Math.min(last, current + 1)),
    })
    timer.current = controls
    return () => {
      controls.stop()
      timer.current = null
    }
  }, [advancing, fill, index, last, width])

  const paused = held || hidden || focused
  useEffect(() => {
    const controls = timer.current
    if (!controls) return
    if (paused) controls.pause()
    else controls.play()
  }, [advancing, index, paused, width])

  /** The visitor is in control from here on. */
  function takeOver() {
    setAutoAdvance(false)
  }

  function goTo(next: number) {
    const clamped = Math.max(0, Math.min(last, next))
    if (clamped !== index) {
      triggerHaptic("selection")
      setIndex(clamped)
    } else {
      animate(x, -index * width, {
        damping: 30,
        stiffness: 260,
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

  const isLast = index === last

  return (
    <motion.div
      className="relative flex h-full flex-col overflow-hidden"
      onBlurCapture={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget))
          setFocused(false)
      }}
      onFocusCapture={() => setFocused(true)}
      ref={root}
      style={{ background, color: "var(--wl-blue)" }}
    >
      {/* Slow ambient light for depth. */}
      <motion.span
        animate={
          reduceMotion ? { x: 0, y: 0 } : { x: [0, 24, 0], y: [0, 18, 0] }
        }
        aria-hidden="true"
        className="wl-ambient pointer-events-none absolute -top-24 -left-20 size-72 rounded-full opacity-50 blur-3xl"
        style={{ background: accent }}
        transition={{ duration: 9, ease: "easeInOut", repeat: Infinity }}
      />

      <header
        className="relative z-10 flex items-center justify-between px-5"
        style={{ color: "var(--wl-ink)", paddingTop: "var(--wl-inset-top)" }}
      >
        <BrandLockup className="h-14" size={32} />
        <AnimatePresence initial={false}>
          {!isLast ? (
            <motion.button
              animate={{ opacity: 1, scale: 1 }}
              className="group inline-flex min-h-11 items-center gap-1 rounded-full py-2 pr-3 pl-4 text-[14px] font-bold tracking-[0.01em] backdrop-blur-md transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--wl-ink)]"
              exit={{ opacity: 0, scale: 0.92 }}
              initial={{ opacity: 0, scale: 0.92 }}
              onClick={(event) =>
                onFinish("skip", originOf(event, root.current))
              }
              style={{
                background: "var(--night-raised,rgba(255,255,255,0.62))",
                boxShadow:
                  "0 6px 16px -8px rgba(30,50,120,0.45), inset 0 0 0 1px rgba(255,255,255,0.85)",
                color: "var(--wl-ink)",
              }}
              type="button"
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.94 }}
            >
              Skip
              <ChevronsRight
                aria-hidden="true"
                className="size-4 opacity-60 transition-transform duration-200 group-hover:translate-x-0.5"
                strokeWidth={2.6}
              />
            </motion.button>
          ) : null}
        </AnimatePresence>
      </header>

      <div
        aria-label="Introduction"
        aria-roledescription="carousel"
        className="relative min-h-0 flex-1"
        onPointerCancel={() => setHeld(false)}
        onPointerDown={() => setHeld(true)}
        onPointerLeave={() => setHeld(false)}
        onPointerUp={() => setHeld(false)}
        ref={viewport}
      >
        <motion.div
          className="flex h-full cursor-grab touch-pan-y active:cursor-grabbing"
          drag="x"
          dragConstraints={{ left: -last * width, right: 0 }}
          dragElastic={0.16}
          onDragEnd={onDragEnd}
          onDragStart={takeOver}
          style={{ width: width * pages.length || "300%", x }}
        >
          {pages.map((page, pageIndex) => (
            <Slide
              active={pageIndex === index}
              index={pageIndex}
              key={page.key}
              page={page}
              progress={progress}
              width={width}
            />
          ))}
        </motion.div>
      </div>

      <div
        className="relative z-10 flex flex-col gap-3 px-6 pt-5"
        style={{ paddingBottom: "calc(var(--wl-inset-bottom) + 4px)" }}
      >
        <div
          aria-label={`Page ${index + 1} of ${pages.length}`}
          className="-my-3 flex justify-center gap-2"
          role="group"
        >
          {pages.map((page, dotIndex) => (
            <Dot
              fill={fill}
              filling={advancing && dotIndex === index}
              index={dotIndex}
              key={page.key}
              onSelect={() => {
                takeOver()
                goTo(dotIndex)
              }}
              passed={dotIndex < index}
              progress={progress}
            />
          ))}
        </div>
        <TapButton
          onClick={(event) => {
            takeOver()
            if (isLast) onFinish("start", originOf(event, root.current))
            else goTo(index + 1)
          }}
          variant="filled"
        >
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              animate={{ opacity: 1, y: 0 }}
              className="inline-flex items-center gap-2"
              exit={{ opacity: 0, y: -5 }}
              initial={{ opacity: 0, y: 5 }}
              key={isLast ? "start" : "next"}
              transition={{
                duration: reduceMotion ? 0 : 0.22,
                ease: "easeOut",
              }}
            >
              {isLast ? "Get started" : "Continue"}
              <ArrowRight aria-hidden="true" className="size-5" />
            </motion.span>
          </AnimatePresence>
        </TapButton>
        <TapButton
          className="!text-[color:var(--wl-ink)]"
          onClick={(event) =>
            onFinish("sign-in", originOf(event, root.current))
          }
          variant="text"
        >
          I already have an account
        </TapButton>
        <nav
          aria-label="About Traketo"
          className="-mt-2 -mb-2 flex items-center justify-center"
        >
          {(
            [
              { href: "/about", label: "About" },
              { href: "/contact", label: "Contact" },
              { href: "/privacy", label: "Privacy" },
              { href: "/terms", label: "Terms" },
            ] as const
          ).map((item, itemIndex) => (
            <Fragment key={item.href}>
              {itemIndex > 0 ? (
                <span
                  aria-hidden="true"
                  className="text-[11px] opacity-40"
                  style={{ color: "var(--wl-muted)" }}
                >
                  ·
                </span>
              ) : null}
              <Link
                className="inline-flex min-h-11 min-w-11 items-center justify-center px-2.5 text-[11.5px] font-bold text-[color:var(--wl-muted)] transition-colors hover:text-[color:var(--wl-ink)] focus-visible:rounded-full focus-visible:outline-2 focus-visible:outline-[color:var(--wl-blue)]"
                href={item.href}
                prefetch={false}
              >
                {item.label}
              </Link>
            </Fragment>
          ))}
        </nav>
      </div>
    </motion.div>
  )
}
