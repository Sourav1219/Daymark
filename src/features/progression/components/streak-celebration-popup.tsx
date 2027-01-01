"use client"

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Crown, Trophy, Sparkles, Check, RotateCcw, X } from "lucide-react"
import { Dialog } from "radix-ui"

import { CompanionFigure } from "@/features/authentication/ui/welcome/companion-figure"
import type { CompletedTaskNotice } from "@/features/quests/components/task-completed-popup"
import { useCompletionPopup } from "@/features/quests/components/use-completion-popup"

import type { StreakDetails } from "../queries/progression-query-service"
import { StreakMotion } from "./streak-motion"
import styles from "./streak-celebration.module.css"

export type StreakCelebrationNotice = Readonly<{
  details?: StreakDetails | undefined
  count: number
  task?: CompletedTaskNotice | undefined
}>

export const streakCelebrationDurationMs = 8_000

function Countdown({
  onClose,
  onKeepOpen,
}: {
  onClose: () => void
  onKeepOpen: () => void
}) {
  const [seconds, setSeconds] = useState(streakCelebrationDurationMs / 1000)
  useEffect(() => {
    const end = Date.now() + streakCelebrationDurationMs
    const timer = window.setInterval(() => {
      const remaining = end - Date.now()
      if (remaining <= 0) {
        window.clearInterval(timer)
        onClose()
      } else setSeconds(Math.ceil(remaining / 1000))
    }, 1000)
    return () => window.clearInterval(timer)
  }, [onClose])

  return (
    <div className={styles.countdown}>
      <span role="timer">
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 16 16"
          fill="none"
          strokeWidth="2"
        >
          <circle cx="8" cy="8" r="6" stroke="#d0dcf5" />
          <circle
            cx="8"
            cy="8"
            r="6"
            stroke="#2f6bf6"
            pathLength="1"
            strokeDasharray="1"
            strokeDashoffset={
              1 - (seconds * 1000) / streakCelebrationDurationMs
            }
            transform="rotate(-90 8 8)"
          />
        </svg>
        Closes in {seconds}s
      </span>
      <button type="button" onClick={onKeepOpen}>
        Keep open
      </button>
    </div>
  )
}

function days(n: number) {
  return n + " " + (n === 1 ? "day" : "days")
}
function goalText(count: number) {
  if (!count) return "Start your streak"
  if (count === 30) return "30 days strong!"
  if (count % 7 === 0)
    return count === 7 ? "One full week!" : count / 7 + " weeks in a row!"
  const remaining = 7 - (count % 7)
  return (
    days(remaining) +
    (count < 7 ? " to a full week" : " to " + (count + remaining) + " days")
  )
}
const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
const shortDate = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  timeZone: "UTC",
})

function Dashboard({ count, details }: StreakCelebrationNotice) {
  const safe = details?.weekDays.some(
    (day) => day.date === details.today && day.keptStreak,
  )
  return (
    <>
      <div className={styles.hero}>
        <StreakMotion mode={count ? "rising" : "unlit"} />
        <Dialog.Title>
          {count ? count + "-day streak" : "Start your streak"}
        </Dialog.Title>
        <Dialog.Description>
          {!count
            ? "Complete one task today to start your streak."
            : safe
              ? "You’re all set for today."
              : "Complete a task today to keep your streak going."}
        </Dialog.Description>
      </div>
      {details && (
        <section className={styles.card}>
          <div className={styles.row}>
            This week
            <small>
              {shortDate.format(new Date(details.weekDays[0]!.date))} –{" "}
              {shortDate.format(new Date(details.weekDays[6]!.date))}
            </small>
          </div>
          <div className={styles.week}>
            {details.weekDays.map(({ date, keptStreak }, i) => (
              <div
                key={date}
                role="img"
                aria-label={date + (keptStreak ? ", completed" : "")}
                aria-current={date === details.today ? "date" : undefined}
              >
                {weekdays[i]}
                <span
                  data-complete={keptStreak}
                  style={
                    keptStreak
                      ? { animationDelay: 320 + 70 * i + "ms" }
                      : undefined
                  }
                >
                  {keptStreak ? (
                    <Check size={17} strokeWidth={3.2} />
                  ) : (
                    Number(date.slice(-2))
                  )}
                </span>
              </div>
            ))}
          </div>
          <div className={styles.best}>
            <span>
              <Trophy size={19} aria-hidden="true" />
              Personal best
            </span>{" "}
            <b>{days(details.best)}</b>
          </div>
        </section>
      )}
    </>
  )
}

function Celebration({
  task,
  count,
}: {
  task: CompletedTaskNotice
  count: number
}) {
  const badge =
    count === 30
      ? "30-day milestone"
      : count % 7 === 0
        ? "Week complete"
        : count === 1
          ? "Streak started"
          : task.personalBest
            ? "New personal best"
            : "Streak extended"
  const Icon =
    count === 30
      ? Crown
      : count % 7 === 0
        ? Sparkles
        : task.personalBest
          ? Trophy
          : null
  return (
    <>
      <div className={styles.peek} aria-hidden="true">
        <div className={styles.fox} data-first={count === 1}>
          <CompanionFigure reacting waving />
          {Icon && (
            <Icon
              className={styles.prize}
              size={39}
              fill="#ffda63"
              stroke="#d98a10"
            />
          )}
        </div>
      </div>
      <StreakMotion mode="earned" />
      <div className={styles.tag}>{badge}</div>
      <Dialog.Title aria-label={count + "-day streak"}>
        {count === 1 ? (
          "1-day streak"
        ) : (
          <>
            <span className={styles.roll} aria-hidden="true">
              <span>{count - 1}</span>
              <span>{count}</span>
            </span>{" "}
            days in a row!
          </>
        )}
      </Dialog.Title>
      <Dialog.Description>
        {count === 1
          ? "Complete a task tomorrow to keep it going."
          : count === 30 || count % 7 === 0
            ? "You did it! Keep the streak going tomorrow."
            : goalText(count) + "."}
      </Dialog.Description>
    </>
  )
}

export function StreakCelebrationPopup({
  notice: { task, count, details },
  onDismiss,
}: Readonly<{
  notice: StreakCelebrationNotice
  onDismiss: () => void
}>) {
  const { closePopup, pending, phase, undoCompletion } = useCompletionPopup(
    task,
    onDismiss,
    "celebrating",
  )
  const previousFocus = useRef<HTMLElement | null>(null)
  const earned = Boolean(task) && phase === "celebrating"
  const undone = phase === "undone"

  const [keepOpen, setKeepOpen] = useState(false)

  return createPortal(
    <Dialog.Root open>
      <div
        className={styles.stage}
        data-sheet={Boolean(task)}
        data-undone={undone}
      >
        <Dialog.Content
          className={styles.panel}
          data-sheet={Boolean(task)}
          onOpenAutoFocus={() => {
            if (document.activeElement instanceof HTMLElement)
              previousFocus.current = document.activeElement
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            previousFocus.current?.focus({ preventScroll: true })
          }}
        >
          <header className={styles.header}>
            {!task && "Your streak"}
            <button
              aria-label="Close streak"
              onClick={closePopup}
              type="button"
            >
              <X size={19} />
            </button>
          </header>
          {!task ? (
            <Dashboard count={count} details={details} />
          ) : earned ? (
            <Celebration count={count} task={task} />
          ) : (
            <div role="status">
              <Dialog.Title>
                {undone ? "Streak updated" : "Couldn’t undo"}
              </Dialog.Title>
              <Dialog.Description>
                {undone
                  ? pending
                    ? "Undoing your task completion…"
                    : "The completion was undone and your streak has been recalculated."
                  : "Undo did not work. Please try once more."}
              </Dialog.Description>
            </div>
          )}
          {task && !undone && (
            <div className={styles.summary}>
              <Check className="task-check-draw" size={24} strokeWidth={3} />
              <strong>{task.title}</strong>
              {task.xpEarned > 0 && <b>+{task.xpEarned} XP</b>}
            </div>
          )}
          <footer className={styles.actions}>
            <div className={styles.buttons}>
              {task && !undone && (
                <button
                  type="button"
                  aria-label="Undo completion"
                  disabled={pending}
                  onClick={undoCompletion}
                >
                  <RotateCcw size={16} aria-hidden="true" /> Undo
                </button>
              )}
              <button
                className={styles.primary}
                type="button"
                onClick={closePopup}
              >
                {undone ? "Continue" : task ? "Done" : "Back to tasks"}
              </button>
            </div>
            {earned && (
              <div className={styles.secondary}>
                {keepOpen ? (
                  <span role="status">Auto-close off</span>
                ) : (
                  <Countdown
                    onClose={closePopup}
                    onKeepOpen={() => setKeepOpen(true)}
                  />
                )}
              </div>
            )}
          </footer>
        </Dialog.Content>
      </div>
    </Dialog.Root>,
    document.getElementById("app-device-viewport") ?? document.body,
  )
}
