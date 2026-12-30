"use client"

import Image from "next/image"
import { motion, useReducedMotion } from "motion/react"
import { Check, Users } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  CalendarCheckIcon,
  type CalendarCheckIconHandle,
} from "@/components/animated-icons/calendar-check"
import {
  FlameIcon,
  type FlameIconHandle,
} from "@/components/animated-icons/flame"
import {
  TimerIcon,
  type TimerIconHandle,
} from "@/components/animated-icons/timer"

type ArtProps = Readonly<{ active: boolean }>

export function Mascot({ size = 220 }: Readonly<{ size?: number }>) {
  return (
    <Image
      alt=""
      style={{ height: "auto", maxWidth: "100cqmin", width: size }}
      height={Math.round((size * 478) / 606)}
      priority
      src="/mascots/traketo-guide-blue-transparent.png"
      width={size}
    />
  )
}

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

const pop = {
  hidden: { opacity: 0, scale: 0.85, y: 12 },
  shown: { opacity: 1, scale: 1, y: 0 },
}

/* Page 1 — plan: the mascot with tasks being ticked off around it. */
export function PlanArt({ active }: ArtProps) {
  const icon = useRef<CalendarCheckIconHandle>(null)
  const reduceMotion = useReducedMotion()
  const [checked, setChecked] = useState(false)
  usePlayWhenActive(active, icon)

  useEffect(() => {
    if (!active) return
    const timer = window.setTimeout(() => setChecked(true), 1100)
    return () => {
      window.clearTimeout(timer)
      setChecked(false)
    }
  }, [active])

  const chips = [
    { label: "Morning run", left: "4%", top: "12%", done: true },
    { label: "Finish report", left: "48%", top: "70%", done: checked },
    { label: "Read 20 pages", left: "56%", top: "6%", done: false },
  ]

  return (
    <div className="relative grid h-full w-full place-items-center [container-type:size]">
      <span
        aria-hidden="true"
        className="absolute aspect-square w-[min(16rem,88cqmin)] rounded-full"
        style={{
          background:
            "radial-gradient(circle at 40% 35%, #ffffff 0%, #e3ecff 45%, #cfdcff 100%)",
        }}
      />
      <motion.div
        animate={reduceMotion || !active ? { y: 0 } : { y: [0, -8, 0] }}
        className="relative"
        transition={{ duration: 3.2, ease: "easeInOut", repeat: Infinity }}
      >
        <Mascot size={290} />
      </motion.div>
      {chips.map((chip, index) => (
        <motion.span
          animate={active ? "shown" : "hidden"}
          className="wl-chip absolute"
          initial="hidden"
          key={chip.label}
          style={{ left: chip.left, top: chip.top }}
          transition={{
            delay: reduceMotion ? 0 : 0.15 + index * 0.12,
            damping: 18,
            stiffness: 260,
            type: "spring",
          }}
          variants={pop}
        >
          <span
            className="grid size-5 place-items-center rounded-full border-2 transition-colors duration-300"
            style={{
              background: chip.done ? "var(--wl-blue)" : "transparent",
              borderColor: chip.done ? "var(--wl-blue)" : "#c5d0e6",
            }}
          >
            {chip.done ? (
              <Check className="size-3 text-white" strokeWidth={3.5} />
            ) : null}
          </span>
          <span
            className="transition-colors duration-300"
            style={{
              color: chip.done ? "var(--wl-muted)" : "var(--wl-ink)",
              textDecoration: chip.done ? "line-through" : "none",
            }}
          >
            {chip.label}
          </span>
        </motion.span>
      ))}
      <motion.span
        animate={active ? "shown" : "hidden"}
        className="wl-chip absolute"
        initial="hidden"
        style={{ bottom: "8%", left: "6%", color: "var(--wl-blue-deep)" }}
        transition={{ delay: reduceMotion ? 0 : 0.55, type: "spring" }}
        variants={pop}
      >
        <CalendarCheckIcon ref={icon} size={18} />
        Today · 3 tasks
      </motion.span>
    </div>
  )
}

/* Page 2 — focus: a timer ring that fills while the clock ticks down. */
export function FocusArt({ active }: ArtProps) {
  const icon = useRef<TimerIconHandle>(null)
  const reduceMotion = useReducedMotion()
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

  const radius = 92
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0")
  const rest = String(seconds % 60).padStart(2, "0")

  return (
    <div className="relative grid h-full w-full place-items-center [container-type:size]">
      <span
        aria-hidden="true"
        className="absolute aspect-square w-[min(16rem,88cqmin)] rounded-full"
        style={{
          background:
            "radial-gradient(circle at 50% 40%, #ffffff 0%, #e9f0ff 55%, #d8e4ff 100%)",
        }}
      />
      <div className="relative grid aspect-square w-[min(14rem,76cqmin)] place-items-center">
        <svg className="absolute inset-0 -rotate-90" viewBox="0 0 224 224">
          <circle
            cx="112"
            cy="112"
            fill="none"
            r={radius}
            stroke="#dfe7f8"
            strokeWidth="14"
          />
          <motion.circle
            animate={{ pathLength: active ? 0.72 : 0 }}
            cx="112"
            cy="112"
            fill="none"
            initial={{ pathLength: 0 }}
            r={radius}
            stroke="url(#wl-focus-gradient)"
            strokeLinecap="round"
            strokeWidth="14"
            transition={{
              duration: reduceMotion ? 0 : 1.6,
              ease: [0.22, 1, 0.36, 1],
            }}
          />
          <defs>
            <linearGradient id="wl-focus-gradient" x1="0" x2="1" y1="0" y2="1">
              <stop offset="0%" stopColor="#a89bff" />
              <stop offset="100%" stopColor="#5b4dff" />
            </linearGradient>
          </defs>
        </svg>
        <div className="relative text-center">
          <span
            className="flex items-center justify-center gap-1.5 text-[13px] font-bold"
            style={{ color: "#5b4dff" }}
          >
            <TimerIcon ref={icon} size={16} /> Deep work
          </span>
          <strong
            className="block font-mono text-[min(44px,15cqmin)] leading-none font-bold tabular-nums"
            style={{ letterSpacing: "-0.04em" }}
          >
            {minutes}:{rest}
          </strong>
        </div>
      </div>
      <motion.span
        animate={active ? "shown" : "hidden"}
        className="wl-chip absolute"
        initial="hidden"
        style={{ bottom: "9%", right: "8%" }}
        transition={{ delay: reduceMotion ? 0 : 0.5, type: "spring" }}
        variants={pop}
      >
        <span className="flex -space-x-2">
          {["#ffb4a2", "#a7c7ff", "#b8e6c4"].map((color, index) => (
            <span
              className="grid size-6 place-items-center rounded-full border-2 border-white text-[10px] font-extrabold"
              key={color}
              style={{ background: color }}
            >
              {"ARK"[index]}
            </span>
          ))}
        </span>
        <Users className="size-3.5" style={{ color: "var(--wl-muted)" }} />3
        focusing
      </motion.span>
    </div>
  )
}

/* Page 3 — grow: a streak flame and a week of finished days. */
export function GrowArt({ active }: ArtProps) {
  const icon = useRef<FlameIconHandle>(null)
  const reduceMotion = useReducedMotion()
  usePlayWhenActive(active, icon)
  const days = ["M", "T", "W", "T", "F", "S", "S"]

  return (
    <div className="relative grid h-full w-full place-items-center [container-type:size]">
      <span
        aria-hidden="true"
        className="absolute aspect-square w-[min(16rem,88cqmin)] rounded-full"
        style={{
          background:
            "radial-gradient(circle at 50% 40%, #fff7ef 0%, #ffe9d6 55%, #ffd9bd 100%)",
        }}
      />
      <div className="relative flex flex-col items-center gap-5">
        <motion.span
          animate={
            active ? { scale: 1, rotate: 0 } : { scale: 0.7, rotate: -8 }
          }
          className="grid aspect-square w-[min(7rem,30cqmin)] place-items-center rounded-[30%] text-white"
          style={{
            background: "linear-gradient(145deg, #ffb057, #ff6a3d)",
            boxShadow: "0 22px 40px -18px rgba(255, 106, 61, 0.85)",
          }}
          transition={{ damping: 12, stiffness: 200, type: "spring" }}
        >
          <FlameIcon ref={icon} size={58} />
        </motion.span>
        <div className="wl-chip flex-col !items-stretch !gap-2 !px-4 !py-3">
          <span className="text-center text-[13px]">7-day streak</span>
          <div className="flex gap-1.5">
            {days.map((day, index) => (
              <motion.span
                animate={
                  active
                    ? { background: "#ff7a45", color: "#ffffff" }
                    : { background: "#f1f3f9", color: "#8a96b0" }
                }
                className="grid size-7 place-items-center rounded-full text-[11px] font-extrabold"
                key={`${day}-${index}`}
                transition={{
                  delay: reduceMotion || !active ? 0 : 0.25 + index * 0.09,
                  duration: 0.25,
                }}
              >
                {day}
              </motion.span>
            ))}
          </div>
        </div>
      </div>
      <motion.span
        animate={active ? "shown" : "hidden"}
        className="wl-chip absolute"
        initial="hidden"
        style={{ color: "#16a34a", right: "9%", top: "14%" }}
        transition={{ delay: reduceMotion ? 0 : 1.05, type: "spring" }}
        variants={pop}
      >
        +35 points
      </motion.span>
    </div>
  )
}
