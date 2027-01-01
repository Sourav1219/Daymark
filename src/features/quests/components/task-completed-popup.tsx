"use client"

import { useEffect, useState } from "react"
import { createPortal } from "react-dom"
import { ArrowRight, Check, RotateCcw, X } from "lucide-react"
import { useReducedMotion } from "motion/react"
import { Dialog } from "radix-ui"
import { useRouter } from "next/navigation"

import { CompanionFigure } from "@/features/authentication/ui/welcome/companion-figure"
import type { CompletionReaction } from "./completion-reaction"
import { CompletionFox } from "./completion-fox"
import styles from "./task-completed-popup.module.css"
import { useCompletionPopup } from "@/features/quests/components/use-completion-popup"

export type CompletedTaskNotice = Readonly<{
  caughtUpCount?: number | undefined
  currentStreak?: number | undefined
  id: string
  personalBest?: boolean | undefined
  streakIncreased?: boolean | undefined
  title: string
  timezone?: string | undefined
  version: number
  baseXp?: number
  xpEarned: number
}>

export const taskCompletedResultDurationMs = 8_000

export function TaskCompletedPopup({
  onDismiss,
  reaction,
  task,
}: Readonly<{
  onDismiss: () => void
  reaction?: CompletionReaction | null
  task: CompletedTaskNotice
}>) {
  const { closePopup, pending, phase, undoCompletion } = useCompletionPopup(
    task,
    onDismiss,
    "completed",
  )

  const router = useRouter()
  const count = task.caughtUpCount
  const undone = phase === "undone"
  const failed = phase === "error"
  const target = document.getElementById("app-device-viewport") ?? document.body
  const reward =
    task.xpEarned > 0 ? (
      <strong>
        +{task.xpEarned} XP
        {task.baseXp && task.xpEarned < task.baseXp ? (
          <small className={styles.rate}>{task.baseXp} base XP</small>
        ) : null}
      </strong>
    ) : null

  useEffect(() => {
    if (pending || failed) return
    const timeout = window.setTimeout(
      onDismiss,
      undone ? 2300 : taskCompletedResultDurationMs,
    )
    return () => window.clearTimeout(timeout)
  }, [onDismiss, failed, pending, task.id, undone])

  if (phase !== "completed" || !count) {
    return createPortal(
      <div className={styles.notice}>
        {phase === "completed" && reaction && (
          <CompletionFox reaction={reaction} />
        )}
        <div role="status">
          {undone ? (
            <RotateCcw aria-hidden />
          ) : (
            !failed && (
              <Check className={`${styles.tick} task-check-draw`} aria-hidden />
            )
          )}
          <span>
            {failed ? (
              "Couldn’t undo completion"
            ) : undone ? (
              "Completion undone"
            ) : (
              <>
                <b>{task.title}</b> complete
              </>
            )}
          </span>
          {phase === "completed" && reward}
        </div>
        {!undone && (
          <button
            type="button"
            aria-label="Undo completion"
            onClick={undoCompletion}
            disabled={pending}
          >
            {failed ? "Retry" : "Undo"}
          </button>
        )}
        <button
          type="button"
          aria-label={undone ? "Continue" : "Dismiss"}
          onClick={closePopup}
        >
          <X aria-hidden />
        </button>
      </div>,
      target,
    )
  }

  return createPortal(
    <Dialog.Root open>
      <div className={styles.stage}>
        <Dialog.Content
          className={styles.card}
          onPointerDownOutside={closePopup}
        >
          <Fox />
          <Dialog.Title>You’re all caught up!</Dialog.Title>
          <Dialog.Description>
            {count} of {count} {count === 1 ? "task" : "tasks"} complete{" "}
            {reward}
          </Dialog.Description>
          <div aria-hidden className={styles.progress}>
            {count <= 14 ? (
              Array.from({ length: count }, (_, index) => <i key={index} />)
            ) : (
              <>
                <i style={{ flex: count - 1 }} />
                <i />
              </>
            )}
          </div>
          <div className={styles.actions}>
            <button
              type="button"
              onClick={undoCompletion}
              aria-label="Undo completion"
            >
              <RotateCcw aria-hidden /> Undo
            </button>
            <button
              type="button"
              onClick={() => {
                closePopup()
                router.replace("/today")
              }}
            >
              Back to Today <ArrowRight aria-hidden />
            </button>
          </div>
          <Countdown />
        </Dialog.Content>
      </div>
    </Dialog.Root>,
    target,
  )
}

function Fox() {
  const reducedMotion = useReducedMotion()
  const [happy, setHappy] = useState(Boolean(reducedMotion))
  useEffect(() => {
    if (happy) return
    const timer = window.setTimeout(() => setHappy(true), 1350)
    return () => window.clearTimeout(timer)
  }, [happy])
  return (
    <div aria-hidden className={styles.fox}>
      <div className={styles.clip}>
        <div className={styles.rise}>
          <CompanionFigure
            peeking
            celebrating
            reacting={happy}
            gazeStyle={happy ? {} : { x: 6, y: 3 }}
          />
        </div>
        <i />
        <i />
      </div>
      <span />
      <span />
    </div>
  )
}

function Countdown() {
  const [seconds, setSeconds] = useState(taskCompletedResultDurationMs / 1000)
  useEffect(() => {
    const end = Date.now() + taskCompletedResultDurationMs
    const timer = window.setInterval(() => {
      setSeconds(Math.max(1, Math.ceil((end - Date.now()) / 1000)))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [])
  return (
    <span className={styles.timer} role="timer">
      <svg
        aria-hidden
        width="14"
        height="14"
        viewBox="0 0 14 14"
        fill="none"
        strokeWidth="2"
      >
        <circle cx="7" cy="7" r="5.5" stroke="#dbe5ff" />
        <circle
          cx="7"
          cy="7"
          r="5.5"
          stroke="#477bff"
          strokeLinecap="round"
          pathLength="1"
          strokeDasharray="1"
          transform="rotate(-90 7 7)"
        />
      </svg>
      Closes in {seconds}s
    </span>
  )
}
