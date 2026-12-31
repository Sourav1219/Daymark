"use client"

import { AnimatePresence, motion } from "motion/react"
import { Check, Flame, Timer } from "lucide-react"
import { useEffect, useRef, useState, useSyncExternalStore } from "react"

import {
  SparklesIcon,
  type SparklesIconHandle,
} from "@/components/animated-icons/sparkles"

import { useWelcomeReducedMotion } from "./use-welcome-reduced-motion"

function subscribeNever() {
  return () => undefined
}

const tasks = [
  { label: "Morning run", meta: "07:00 · Health" },
  { label: "Finish the report", meta: "11:30 · Work" },
  { label: "Read 20 pages", meta: "21:00 · Personal" },
]

/** A small card that drifts up and down, out of step with its neighbours. */
function FloatingChip({
  active,
  children,
  className,
  delay,
  duration,
}: Readonly<{
  active: boolean
  children: React.ReactNode
  className: string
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

/**
 * The app at work, sized for one onboarding page: today's tasks get ticked
 * off one by one, the progress bar fills and points land.
 */
export function TodayPreviewArt({ active }: Readonly<{ active: boolean }>) {
  const reduceMotion = useWelcomeReducedMotion()
  const sparkles = useRef<SparklesIconHandle>(null)
  const [ticked, setDone] = useState(0)
  // Server and first client render must match, so the still reduced-motion
  // state ("2 of 3 done") only applies once the page has hydrated.
  const hydrated = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  )
  const done = reduceMotion && hydrated ? 2 : ticked

  useEffect(() => {
    if (!active || reduceMotion) return
    const step = window.setInterval(
      () => setDone((value) => (value >= tasks.length ? 0 : value + 1)),
      1300,
    )
    return () => {
      window.clearInterval(step)
      setDone(0)
    }
  }, [active, reduceMotion])

  useEffect(() => {
    if (done > 0) sparkles.current?.startAnimation()
  }, [done])

  return (
    <div className="relative grid h-full w-full place-items-center [container-type:size]">
      <span
        aria-hidden="true"
        className="absolute inset-4 rounded-full blur-2xl"
        style={{ background: "var(--night-panel, rgba(255, 255, 255, 0.75))" }}
      />
      <FloatingChip
        active={active}
        className="-left-3 top-1"
        delay={0.5}
        duration={4.2}
      >
        <Timer
          aria-hidden="true"
          className="size-4 text-[#6d5cff] dark:text-violet-300"
        />
        Focus · 25:00
      </FloatingChip>
      <FloatingChip
        active={active}
        className="-right-3 bottom-2"
        delay={0.7}
        duration={5}
      >
        <Flame aria-hidden="true" className="size-4 text-[#ff6a3d]" />
        7-day streak
      </FloatingChip>
      <motion.article
        animate={active ? { opacity: 1, y: 0 } : { opacity: 0.6, y: 10 }}
        className="relative w-[17.5rem] rounded-[26px] bg-white dark:bg-neutral-800 p-4"
        style={{
          boxShadow:
            "0 1px 0 rgba(255,255,255,0.9) inset, 0 30px 60px -30px rgba(15, 27, 61, 0.55), 0 8px 18px -12px rgba(47, 107, 246, 0.35)",
        }}
        transition={{ damping: 22, stiffness: 220, type: "spring" }}
      >
        <div className="mb-3 flex items-center justify-between">
          <strong className="text-[15px]">Today</strong>
          <span
            className="text-[12.5px] font-bold"
            style={{ color: "var(--wl-muted)" }}
          >
            {done} of {tasks.length} done
          </span>
        </div>
        <div
          className="mb-2 h-1.5 overflow-hidden rounded-full"
          style={{ background: "var(--night-edge, #e8edf8)" }}
        >
          <motion.span
            animate={{ width: `${(done / tasks.length) * 100}%` }}
            className="block h-full rounded-full"
            style={{ background: "var(--wl-blue)" }}
            transition={{ damping: 24, stiffness: 180, type: "spring" }}
          />
        </div>
        <ul className="m-0 flex list-none flex-col p-0">
          {tasks.map((task, index) => {
            const isDone = index < done
            return (
              <li className="flex items-center gap-3 py-2" key={task.label}>
                <motion.span
                  animate={{
                    backgroundColor: isDone ? "#2f6bf6" : "#ffffff",
                    borderColor: isDone ? "#2f6bf6" : "#c9d3e8",
                    scale: isDone ? [1, 1.18, 1] : 1,
                  }}
                  className="grid size-6 shrink-0 place-items-center rounded-full border-2"
                  transition={{ duration: 0.3 }}
                >
                  {isDone ? (
                    <Check className="size-3.5 text-white" strokeWidth={3.5} />
                  ) : null}
                </motion.span>
                <span className="flex min-w-0 flex-col">
                  <span
                    className="truncate text-[14.5px] font-bold transition-colors duration-300"
                    style={{
                      color: isDone ? "var(--wl-muted)" : "var(--wl-ink)",
                      textDecoration: isDone ? "line-through" : "none",
                    }}
                  >
                    {task.label}
                  </span>
                  <span
                    className="text-[12px] font-semibold"
                    style={{ color: "var(--wl-muted)" }}
                  >
                    {task.meta}
                  </span>
                </span>
              </li>
            )
          })}
        </ul>
        <AnimatePresence>
          {done > 0 ? (
            <motion.span
              animate={{ opacity: 1, scale: 1, y: 0 }}
              className="wl-chip absolute -top-4 -right-2"
              exit={{ opacity: 0, scale: 0.9, y: -6 }}
              initial={{ opacity: 0, scale: 0.8, y: 8 }}
              key={done}
              style={{ color: "var(--night-green,#16a34a)" }}
              transition={{ damping: 18, stiffness: 300, type: "spring" }}
            >
              <SparklesIcon ref={sparkles} size={16} /> +{done * 20} points
            </motion.span>
          ) : null}
        </AnimatePresence>
      </motion.article>
    </div>
  )
}
