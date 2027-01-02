"use client"

import { motion } from "motion/react"
import { Award, Check, ShieldCheck, Users } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  FlameIcon,
  type FlameIconHandle,
} from "@/components/animated-icons/flame"
import {
  SparklesIcon,
  type SparklesIconHandle,
} from "@/components/animated-icons/sparkles"
import {
  TimerIcon,
  type TimerIconHandle,
} from "@/components/animated-icons/timer"

import { useWelcomeReducedMotion } from "./use-welcome-reduced-motion"

type ArtProps = Readonly<{ active: boolean }>

/** Re-runs an animated icon whenever its page becomes active. */
function usePlayWhenActive(
  active: boolean,
  handle: { current: { startAnimation: () => void } | null },
) {
  useEffect(() => {
    if (!active) return
    const first = window.setTimeout(() => handle.current?.startAnimation(), 250)
    const loop = window.setInterval(
      () => handle.current?.startAnimation(),
      3200,
    )
    return () => {
      window.clearTimeout(first)
      window.clearInterval(loop)
    }
  }, [active, handle])
}

/** Shared gentle drift chip matching Page 1's TodayPreviewArt language. */
function SlideChip({
  active,
  children,
  className,
  color,
  delay,
  duration,
}: Readonly<{
  active: boolean
  children: React.ReactNode
  className: string
  color?: string
  delay: number
  duration: number
}>) {
  const reduceMotion = useWelcomeReducedMotion()
  return (
    <motion.span
      animate={
        active
          ? {
              opacity: 1,
              scale: 1,
              y: reduceMotion ? 0 : [0, -7, 0],
            }
          : { opacity: 0, scale: 0.85, y: 10 }
      }
      className={`wl-chip absolute z-10 ${className}`}
      initial={{ opacity: 0, scale: 0.85, y: 10 }}
      {...(color ? { style: { color } } : {})}
      transition={{
        opacity: { delay: active ? delay : 0, duration: 0.3 },
        scale: {
          delay: active ? delay : 0,
          damping: 16,
          stiffness: 240,
          type: "spring",
        },
        y:
          active && !reduceMotion
            ? { delay, duration, ease: "easeInOut", repeat: Infinity }
            : { duration: 0.3 },
      }}
    >
      {children}
    </motion.span>
  )
}

const cardShadow =
  "0 1px 0 rgba(255,255,255,0.9) inset, 0 30px 60px -30px rgba(15, 27, 61, 0.55), 0 8px 18px -12px rgba(91, 77, 255, 0.28)"

const warmCardShadow =
  "0 1px 0 rgba(255,255,255,0.9) inset, 0 30px 60px -30px rgba(15, 27, 61, 0.55), 0 8px 18px -12px rgba(255, 106, 61, 0.28)"

/* Page 2 — focus: same elevated Traketo app card as Page 1, featuring a live
   focus ring and study room strip with matching floating chips. */
export function FocusArt({ active }: ArtProps) {
  const icon = useRef<TimerIconHandle>(null)
  const reduceMotion = useWelcomeReducedMotion()
  const [seconds, setSeconds] = useState(25 * 60)
  usePlayWhenActive(active, icon)

  useEffect(() => {
    if (!active || reduceMotion) return
    const tick = window.setInterval(
      () => setSeconds((value) => (value <= 0 ? 25 * 60 : value - 1)),
      1000,
    )
    return () => {
      window.clearInterval(tick)
      setSeconds(25 * 60)
    }
  }, [active, reduceMotion])

  const radius = 58
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0")
  const rest = String(seconds % 60).padStart(2, "0")

  return (
    <div className="relative grid h-full w-full place-items-center [container-type:size]">
      <span
        aria-hidden="true"
        className="absolute inset-4 rounded-full blur-2xl"
        style={{ background: "var(--night-panel, rgba(255, 255, 255, 0.78))" }}
      />
      <motion.article
        animate={active ? { opacity: 1, y: 0 } : { opacity: 0.6, y: 10 }}
        className="relative w-[17.5rem] rounded-[26px] bg-white p-4 dark:bg-neutral-800"
        style={{ boxShadow: cardShadow }}
        transition={{ damping: 22, stiffness: 220, type: "spring" }}
      >
        <SlideChip
          active={active}
          className="-top-6 -left-3"
          delay={0.45}
          duration={4.4}
        >
          <ShieldCheck
            aria-hidden="true"
            className="size-4 text-[#6d5cff] dark:text-violet-300"
          />
          Quiet mode
        </SlideChip>
        <SlideChip
          active={active}
          className="-right-3 -bottom-6"
          delay={0.68}
          duration={5.1}
        >
          <Users
            aria-hidden="true"
            className="size-4 text-[#6d5cff] dark:text-violet-300"
          />
          Study rooms
        </SlideChip>
        <div className="mb-3 flex items-center justify-between pt-1">
          <strong className="text-[15px]">Deep work</strong>
          <span
            className="text-[12.5px] font-bold"
            style={{ color: "var(--wl-muted)" }}
          >
            25 min block
          </span>
        </div>

        <div className="relative mx-auto my-1 grid size-[8.75rem] place-items-center">
          <svg className="absolute inset-0 -rotate-90" viewBox="0 0 140 140">
            <circle
              cx="70"
              cy="70"
              fill="none"
              r={radius}
              stroke="var(--night-edge, #e8edf8)"
              strokeWidth="10"
            />
            <motion.circle
              animate={{ pathLength: active ? 0.72 : 0 }}
              cx="70"
              cy="70"
              fill="none"
              initial={{ pathLength: 0 }}
              r={radius}
              stroke="url(#wl-focus-gradient)"
              strokeLinecap="round"
              strokeWidth="10"
              transition={{
                duration: reduceMotion ? 0 : 1.4,
                ease: [0.22, 1, 0.36, 1],
              }}
            />
            <defs>
              <linearGradient
                id="wl-focus-gradient"
                x1="0"
                x2="1"
                y1="0"
                y2="1"
              >
                <stop offset="0%" stopColor="#9d8dff" />
                <stop offset="100%" stopColor="#5b4dff" />
              </linearGradient>
            </defs>
          </svg>
          <div className="relative text-center">
            <span
              className="mb-0.5 flex items-center justify-center gap-1 text-[11px] font-extrabold"
              style={{ color: "var(--night-purple, #5b4dff)" }}
            >
              <TimerIcon ref={icon} size={13} /> Focus
            </span>
            <strong
              className="block font-mono text-[29px] leading-none font-bold tabular-nums"
              style={{ letterSpacing: "-0.04em" }}
            >
              {minutes}:{rest}
            </strong>
          </div>
        </div>

        <div
          className="mt-3 flex items-center justify-between rounded-2xl px-3 py-2"
          style={{ background: "var(--night-raised, #f4f6ff)" }}
        >
          <span className="flex items-center gap-2">
            <span className="flex -space-x-2">
              {["#ffb4a2", "#a7c7ff", "#b8e6c4"].map((color, index) => (
                <span
                  className="grid size-6 place-items-center rounded-full border-2 border-white text-[10px] font-extrabold dark:border-neutral-800"
                  key={color}
                  style={{ background: color, color: "#142954" }}
                >
                  {"ARK"[index]}
                </span>
              ))}
            </span>
            <span
              className="text-[12px] font-bold"
              style={{ color: "var(--wl-ink)" }}
            >
              3 focusing now
            </span>
          </span>
          <span
            className="rounded-full px-2 py-0.5 text-[10.5px] font-extrabold"
            style={{
              background: "var(--night-green-tint, #e2f7ef)",
              color: "var(--night-green, #097548)",
            }}
          >
            Live
          </span>
        </div>
      </motion.article>
    </div>
  )
}

/* Page 3 — grow: same elevated Traketo app card as Page 1, featuring a streak
   header, 7-day completion row, weekly goal bar, and matching floating chips. */
export function GrowArt({ active }: ArtProps) {
  const icon = useRef<FlameIconHandle>(null)
  const sparkles = useRef<SparklesIconHandle>(null)
  const reduceMotion = useWelcomeReducedMotion()
  usePlayWhenActive(active, icon)
  usePlayWhenActive(active, sparkles)
  const days = ["M", "T", "W", "T", "F", "S", "S"]

  return (
    <div className="relative grid h-full w-full place-items-center [container-type:size]">
      <span
        aria-hidden="true"
        className="absolute inset-4 rounded-full blur-2xl"
        style={{ background: "var(--night-panel, rgba(255, 255, 255, 0.78))" }}
      />
      <motion.article
        animate={active ? { opacity: 1, y: 0 } : { opacity: 0.6, y: 10 }}
        className="relative w-[17.5rem] rounded-[26px] bg-white p-4 dark:bg-neutral-800"
        style={{ boxShadow: warmCardShadow }}
        transition={{ damping: 22, stiffness: 220, type: "spring" }}
      >
        <SlideChip
          active={active}
          className="-top-6 -right-2"
          color="var(--night-green, #097548)"
          delay={0.45}
          duration={4.3}
        >
          <SparklesIcon ref={sparkles} size={15} /> +35 points
        </SlideChip>
        <SlideChip
          active={active}
          className="-bottom-6 -left-3"
          delay={0.68}
          duration={5.2}
        >
          <Award aria-hidden="true" className="size-4 text-[#ff6a3d]" />
          New best
        </SlideChip>
        <div className="mb-3 flex items-center justify-between">
          <strong className="text-[15px]">This week</strong>
          <span
            className="text-[12.5px] font-bold"
            style={{ color: "var(--wl-muted)" }}
          >
            5 of 5 goals
          </span>
        </div>

        <div
          className="mb-3 flex items-center gap-3 rounded-2xl p-2.5"
          style={{ background: "var(--night-raised, #fff6f0)" }}
        >
          <motion.span
            animate={
              active ? { scale: 1, rotate: 0 } : { scale: 0.8, rotate: -8 }
            }
            className="grid size-12 shrink-0 place-items-center rounded-[15px] text-white"
            style={{
              background: "linear-gradient(145deg, #ffb057, #ff6a3d)",
              boxShadow: "0 10px 22px -10px rgba(254, 113, 50, 0.55)",
            }}
            transition={{ damping: 14, stiffness: 220, type: "spring" }}
          >
            <FlameIcon ref={icon} size={26} />
          </motion.span>
          <div className="min-w-0 flex-1">
            <strong className="block text-[20px] leading-tight font-extrabold tracking-tight">
              7-day streak
            </strong>
            <span
              className="text-[12px] font-semibold"
              style={{ color: "var(--wl-muted)" }}
            >
              142 XP earned this week
            </span>
          </div>
        </div>

        <div className="mb-3.5 grid grid-cols-7 gap-1.5">
          {days.map((day, index) => (
            <motion.span
              animate={
                active
                  ? {
                      background: "var(--night-amber-tint, #ffe6d5)",
                      color: "var(--night-amber, #9a3d00)",
                      scale: [1, 1.08, 1],
                    }
                  : {
                      background: "var(--night-raised, #f1f3f9)",
                      color: "var(--night-muted, #57627a)",
                      scale: 1,
                    }
              }
              className="grid h-10 content-center justify-items-center gap-0.5 rounded-xl py-1 text-[11px] font-extrabold"
              key={`${day}-${index}`}
              transition={{
                delay: reduceMotion || !active ? 0 : 0.2 + index * 0.08,
                duration: 0.28,
              }}
            >
              <span>{day}</span>
              <Check className="size-2.5 opacity-80" strokeWidth={3.2} />
            </motion.span>
          ))}
        </div>

        <div className="flex items-center justify-between text-[11.5px] font-bold">
          <span style={{ color: "var(--wl-muted)" }}>Weekly momentum</span>
          <span style={{ color: "var(--night-amber, #b45309)" }}>100%</span>
        </div>
        <div
          className="mt-1.5 h-1.5 overflow-hidden rounded-full"
          style={{ background: "var(--night-edge, #f3e8e0)" }}
        >
          <motion.span
            animate={{ width: active ? "100%" : "0%" }}
            className="block h-full rounded-full"
            style={{
              background: "linear-gradient(90deg, #ffb057, #ff6a3d)",
            }}
            transition={{
              delay: reduceMotion ? 0 : 0.25,
              duration: reduceMotion ? 0 : 0.9,
              ease: [0.22, 1, 0.36, 1],
            }}
          />
        </div>
      </motion.article>
    </div>
  )
}
