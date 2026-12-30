"use client"

import { AnimatePresence, motion, useReducedMotion } from "motion/react"
import { ArrowRight, Check } from "lucide-react"
import { useEffect, useRef, useState } from "react"

import {
  SparklesIcon,
  type SparklesIconHandle,
} from "@/components/animated-icons/sparkles"

import { TapButton } from "./tap-button"

const tasks = [
  { label: "Morning run", meta: "07:00 · Health" },
  { label: "Finish the report", meta: "11:30 · Work" },
  { label: "Read 20 pages", meta: "21:00 · Personal" },
]

/**
 * Concept C — a living preview: the screen shows the app at work (tasks being
 * finished, a focus session running, points landing) before sign-up.
 */
export function ConceptPreview() {
  const reduceMotion = useReducedMotion()
  const sparkles = useRef<SparklesIconHandle>(null)
  // 0..3 tasks done; loops so the preview keeps telling the story.
  const [done, setDone] = useState(reduceMotion ? 2 : 0)

  useEffect(() => {
    if (reduceMotion) return
    const step = window.setInterval(
      () => setDone((value) => (value >= tasks.length ? 0 : value + 1)),
      1400,
    )
    return () => window.clearInterval(step)
  }, [reduceMotion])

  useEffect(() => {
    if (done > 0) sparkles.current?.startAnimation()
  }, [done])

  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      style={{ background: "var(--wl-surface)" }}
    >
      <header className="flex h-14 items-center px-5">
        <span className="wl-wordmark">
          <span aria-hidden="true" className="wl-wordmark__mark" />
          Traketo
        </span>
      </header>

      <div className="relative min-h-0 flex-1 px-5">
        <div className="relative mx-auto flex h-full max-w-[22rem] flex-col justify-center gap-3">
          {/* Today card */}
          <motion.article
            animate={{ opacity: 1, y: 0 }}
            className="rounded-[26px] bg-white p-4"
            initial={reduceMotion ? false : { opacity: 0, y: 18 }}
            style={{ boxShadow: "0 18px 40px -26px rgba(15, 27, 61, 0.55)" }}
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
              className="mb-3 h-1.5 overflow-hidden rounded-full"
              style={{ background: "#e8edf8" }}
            >
              <motion.span
                animate={{ width: `${(done / tasks.length) * 100}%` }}
                className="block h-full rounded-full"
                style={{ background: "var(--wl-blue)" }}
                transition={{ damping: 24, stiffness: 180, type: "spring" }}
              />
            </div>
            <ul className="m-0 flex list-none flex-col gap-1 p-0">
              {tasks.map((task, index) => {
                const isDone = index < done
                return (
                  <li
                    className="flex items-center gap-3 rounded-2xl px-1 py-2"
                    key={task.label}
                  >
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
                        <Check
                          className="size-3.5 text-white"
                          strokeWidth={3.5}
                        />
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
          </motion.article>

          {/* Focus + streak row */}
          <div className="grid grid-cols-2 gap-3">
            <motion.article
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col gap-1 rounded-[22px] p-4 text-white"
              initial={reduceMotion ? false : { opacity: 0, y: 18 }}
              style={{
                background: "linear-gradient(150deg, #4a7dff, #2156e6)",
              }}
              transition={{
                damping: 22,
                delay: 0.1,
                stiffness: 220,
                type: "spring",
              }}
            >
              <span className="text-[12px] font-bold opacity-85">
                Focus session
              </span>
              <strong className="font-mono text-[26px] leading-none tabular-nums">
                18:42
              </strong>
              <span className="text-[12px] font-semibold opacity-85">
                Deep work
              </span>
            </motion.article>
            <motion.article
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col gap-1 rounded-[22px] bg-white p-4"
              initial={reduceMotion ? false : { opacity: 0, y: 18 }}
              style={{ boxShadow: "0 18px 40px -26px rgba(15, 27, 61, 0.5)" }}
              transition={{
                damping: 22,
                delay: 0.18,
                stiffness: 220,
                type: "spring",
              }}
            >
              <span
                className="text-[12px] font-bold"
                style={{ color: "var(--wl-muted)" }}
              >
                Streak
              </span>
              <strong className="text-[26px] leading-none">🔥 7</strong>
              <span
                className="text-[12px] font-semibold"
                style={{ color: "var(--wl-muted)" }}
              >
                days in a row
              </span>
            </motion.article>
          </div>

          <AnimatePresence>
            {done > 0 ? (
              <motion.span
                animate={{ opacity: 1, scale: 1, y: 0 }}
                className="wl-chip absolute -top-1 right-0"
                exit={{ opacity: 0, scale: 0.9, y: -6 }}
                initial={{ opacity: 0, scale: 0.8, y: 8 }}
                key={done}
                style={{ color: "#16a34a" }}
                transition={{ damping: 18, stiffness: 300, type: "spring" }}
              >
                <SparklesIcon ref={sparkles} size={16} /> +{done * 20} points
              </motion.span>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      <div className="flex flex-col gap-3 px-6 pt-4">
        <div className="mb-1 flex flex-col gap-2">
          <h1 className="wl-display !text-[30px]">Your day, made doable.</h1>
          <p className="wl-body">
            Plan tasks, focus with friends and watch your streak grow.
          </p>
        </div>
        <TapButton href="/sign-up" variant="filled">
          Get started <ArrowRight aria-hidden="true" className="size-5" />
        </TapButton>
        <TapButton href="/sign-in?mode=login" variant="text">
          I already have an account
        </TapButton>
      </div>
    </div>
  )
}
