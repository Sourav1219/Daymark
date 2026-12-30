"use client"

import {
  AnimatePresence,
  animate,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useTransform,
  type MotionValue,
  type PanInfo,
} from "motion/react"
import { ArrowRight } from "lucide-react"
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentType,
  type MouseEvent,
  type ReactNode,
} from "react"

import { triggerHaptic } from "@/lib/platform/platform-bridge"

import { AppIcon } from "./brand-mark"
import { TapButton } from "./tap-button"

export type CarouselTheme = Readonly<{
  /** Primary colour of the page (button, accent words, indicator). */
  accent: string
  /** Darker partner used for gradient text. */
  accentDeep: string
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
  hidden: { filter: "blur(8px)", opacity: 0, y: 14 },
  shown: { filter: "blur(0px)", opacity: 1, y: 0 },
}

function Title({
  active,
  page,
}: Readonly<{ active: boolean; page: CarouselPage }>) {
  const reduceMotion = useReducedMotion()
  let wordIndex = 0

  return (
    <h1 className="wl-display !text-[34px]" style={{ color: "var(--wl-ink)" }}>
      {page.title.map((segment, segmentIndex) => (
        <span className="block" key={segmentIndex}>
          {segment.text.split(" ").map((word) => {
            const delay = reduceMotion ? 0 : 0.08 + wordIndex++ * 0.06
            return (
              <motion.span
                animate={active || reduceMotion ? "shown" : "hidden"}
                className="mr-[0.24em] inline-block"
                initial={reduceMotion ? false : "hidden"}
                key={`${segmentIndex}-${word}-${delay}`}
                style={
                  segment.accent
                    ? {
                        backgroundClip: "text",
                        backgroundImage: `linear-gradient(100deg, ${page.theme.accent}, ${page.theme.accentDeep})`,
                        color: "transparent",
                        WebkitBackgroundClip: "text",
                      }
                    : {}
                }
                transition={{ delay, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                variants={wordVariants}
              >
                {word}
              </motion.span>
            )
          })}
        </span>
      ))}
    </h1>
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
      className="flex h-full shrink-0 flex-col"
      style={{ width: width || "100%" }}
    >
      <motion.div
        className="min-h-0 flex-1 px-4"
        style={{ opacity: artOpacity, scale: artScale, x: artX }}
      >
        <FitToSpace>
          <Art active={active} />
        </FitToSpace>
      </motion.div>
      <motion.div
        className="flex flex-col gap-3 px-7 pt-2"
        style={{ opacity: textOpacity, x: textX }}
      >
        <Title active={active} page={page} />
        <p className="wl-body">{page.body}</p>
      </motion.div>
    </section>
  )
}

function Dot({
  index,
  onSelect,
  progress,
}: Readonly<{
  index: number
  onSelect: () => void
  progress: MotionValue<number>
}>) {
  const distance = useTransform(progress, (value) =>
    Math.min(1, Math.abs(value - index)),
  )
  const width = useTransform(distance, [0, 1], [28, 8])
  const opacity = useTransform(distance, [0, 1], [1, 0.28])

  return (
    <motion.button
      aria-label={`Go to page ${index + 1}`}
      className="h-2 rounded-full"
      onClick={onSelect}
      style={{ background: "currentColor", opacity, width }}
      type="button"
    />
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
  const reduceMotion = useReducedMotion()
  const root = useRef<HTMLDivElement>(null)
  const viewport = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  const [index, setIndex] = useState(0)
  const x = useMotionValue(0)
  const last = pages.length - 1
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
  const background = useMotionTemplate`radial-gradient(120% 70% at 50% 18%, ${top} 0%, ${bottom} 72%)`
  const buttonGlow = useMotionTemplate`0 16px 30px -14px ${accent}`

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
      ref={root}
      style={{ background, color: accent }}
    >
      {/* Slow ambient light for depth. */}
      <motion.span
        animate={
          reduceMotion ? { x: 0, y: 0 } : { x: [0, 24, 0], y: [0, 18, 0] }
        }
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 -left-20 size-72 rounded-full opacity-50 blur-3xl"
        style={{ background: accent }}
        transition={{ duration: 9, ease: "easeInOut", repeat: Infinity }}
      />

      <header
        className="relative z-10 flex items-center justify-between px-5"
        style={{ paddingTop: "var(--wl-inset-top)" }}
      >
        <span className="wl-wordmark h-14" style={{ color: "var(--wl-ink)" }}>
          <AppIcon size={28} />
          Traketo
        </span>
        <AnimatePresence initial={false}>
          {!isLast ? (
            <motion.button
              animate={{ opacity: 1 }}
              className="min-h-12 rounded-full px-4 text-[15px] font-bold"
              exit={{ opacity: 0 }}
              initial={{ opacity: 0 }}
              onClick={(event) =>
                onFinish("skip", originOf(event, root.current))
              }
              style={{
                background: "rgba(255,255,255,0.55)",
                color: "var(--wl-ink)",
              }}
              type="button"
            >
              Skip
            </motion.button>
          ) : null}
        </AnimatePresence>
      </header>

      <div
        aria-label="Introduction"
        aria-roledescription="carousel"
        className="relative min-h-0 flex-1"
        ref={viewport}
      >
        <motion.div
          className="flex h-full cursor-grab touch-pan-y active:cursor-grabbing"
          drag="x"
          dragConstraints={{ left: -last * width, right: 0 }}
          dragElastic={0.16}
          onDragEnd={onDragEnd}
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
          className="flex justify-center gap-2 pb-2"
          role="group"
        >
          {pages.map((page, dotIndex) => (
            <Dot
              index={dotIndex}
              key={page.key}
              onSelect={() => goTo(dotIndex)}
              progress={progress}
            />
          ))}
        </div>
        <TapButton
          onClick={(event) =>
            isLast
              ? onFinish("start", originOf(event, root.current))
              : goTo(index + 1)
          }
          style={{
            backgroundColor: accent,
            boxShadow: buttonGlow,
          }}
          variant="filled"
        >
          <AnimatePresence initial={false} mode="popLayout">
            <motion.span
              animate={{ filter: "blur(0px)", opacity: 1, y: 0 }}
              className="inline-flex items-center gap-2"
              exit={{ filter: "blur(6px)", opacity: 0, y: -12 }}
              initial={{ filter: "blur(6px)", opacity: 0, y: 12 }}
              key={isLast ? "start" : "next"}
              transition={{ duration: 0.28 }}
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
      </div>
    </motion.div>
  )
}
