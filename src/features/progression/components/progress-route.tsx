import Link from "next/link"
import { Check, CircleCheck, RotateCcw } from "lucide-react"

import "@/app/styles/progress-redesign.css"

import { RollingNumber } from "@/components/system/rolling-number"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { MeterFill } from "@/features/progression/components/meter-fill"
import { ProgressShowMore } from "@/features/progression/components/progress-show-more"
import { ProgressWeek } from "@/features/progression/components/progress-week"
import { StreakFlame } from "@/features/progression/components/streak-flame"
import { calculateQuestXp } from "@/features/progression/domain/progression"
import { getProgressionDashboard } from "@/features/progression/queries/progression-query-service"
import { questHomeHref } from "@/features/quests/domain/quest-links"
import { formatLocalDate } from "@/lib/formatting/date"

/** What happened, in a word or two, under each task in Recent wins. */
const historyLabels = {
  quest_completion: "Completed",
  quest_delete_reversal: "Deleted task correction",
  quest_failure_penalty: "Missed",
  quest_reopen_reversal: "Reopened task correction",
  quest_restore: "Completed task restored",
} as const

/** Recent wins shown before "Show more". */
const winsShown = 5

function points(value: number) {
  return `${value} ${value === 1 ? "point" : "points"}`
}

function signed(value: number) {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${Math.abs(value)}`
}

function timeOfDay(iso: string, timezone: string) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(iso))
}

/** The level in a ring, the way Home's summary shows the day. */
function LevelRing({
  earned,
  target,
  level,
  percent,
}: Readonly<{
  level: number
  percent: number
  earned: number
  target: number
}>) {
  const radius = 42
  const circumference = 2 * Math.PI * radius
  const share = Math.max(0, Math.min(100, percent)) / 100
  return (
    <span
      className="pg-ring"
      role="progressbar"
      aria-label={`Level ${level} progress: ${earned} of ${target} points`}
      aria-valuenow={earned}
      aria-valuemin={0}
      aria-valuemax={target}
    >
      <svg viewBox="0 0 96 96">
        <circle className="pg-ring__track" cx="48" cy="48" r={radius} />
        {share > 0 ? (
          <circle
            className="pg-ring__arc"
            cx="48"
            cy="48"
            r={radius}
            strokeDasharray={`${circumference * share} ${circumference}`}
          />
        ) : null}
        {share > 0 && share < 1 ? (
          <circle
            className="pg-ring__tip"
            cx="90"
            cy="48"
            r="4.7"
            transform={`rotate(${share * 360} 48 48)`}
          />
        ) : null}
      </svg>
      <span className="pg-ring__face">
        <strong>{level}</strong>
        <small>Level</small>
      </span>
    </span>
  )
}

export async function ProgressRoute({
  access,
  selectedDate,
  timezone,
}: {
  access: AccessContext
  selectedDate?: string
  timezone?: string
}) {
  const progress = await getProgressionDashboard(access, {
    ...(selectedDate ? { historyDate: selectedDate } : {}),
    ...(timezone ? { timezone } : {}),
  })
  const { level } = progress
  const weekDays = progress.weekDays ?? []
  const today = progress.today ?? ""
  const fresh =
    progress.totalXp <= 0 &&
    progress.history.length === 0 &&
    !progress.bestStreak
  const goalMet =
    progress.daily.goal > 0 && progress.daily.xp >= progress.daily.goal
  const yesterday = today
    ? (() => {
        const day = new Date(`${today}T00:00:00Z`)
        day.setUTCDate(day.getUTCDate() - 1)
        return day.toISOString().slice(0, 10)
      })()
    : ""

  const historyByDate = new Map<string, typeof progress.history>()
  for (const entry of progress.history) {
    const entries = historyByDate.get(entry.earnedForLocalDate) ?? []
    historyByDate.set(entry.earnedForLocalDate, [...entries, entry])
  }
  const hiddenWins = Math.max(0, progress.history.length - winsShown)

  return (
    <div className="pg" data-fresh={fresh}>
      <header className="pg-head">
        <h1>Progress</h1>
        <p>
          <span>
            {progress.totalXp} total{" "}
            {progress.totalXp === 1 ? "point" : "points"}
          </span>
          {progress.completedToday > 0 && (
            <> · {progress.completedToday} done today</>
          )}
        </p>
      </header>
      <section aria-label="Level" className="pg-card pg-level">
        <LevelRing
          level={level.level}
          percent={level.percent}
          earned={level.pointsInLevel}
          target={level.pointsForLevel}
        />
        <div className="pg-level__copy">
          <strong>
            {points(level.pointsToNextLevel)} to Level {level.level + 1}
          </strong>
          <span>
            {fresh
              ? "Finish your first task to start filling the ring."
              : `${level.pointsInLevel} of ${level.pointsForLevel} points earned`}
          </span>
        </div>
      </section>
      <ProgressWeek
        days={weekDays}
        goal={progress.weekly.goal}
        today={today}
        total={progress.weekly.xp}
      />

      <div className="pg-pair">
        <section
          aria-labelledby="pg-today-heading"
          className="pg-card pg-tile"
          data-met={goalMet}
        >
          <div className="pg-tile__top">
            <h2 className="pg-tile__label" id="pg-today-heading">
              Today
            </h2>
            {goalMet ? <CheckIcon /> : null}
          </div>
          <p className="pg-tile__value">
            <RollingNumber value={progress.daily.xp} />
            {progress.daily.goal > 0 ? (
              <small> / {progress.daily.goal}</small>
            ) : null}
          </p>
          <span className="pg-tile__note">
            {goalMet
              ? "Goal met"
              : progress.daily.goal > 0
                ? `${points(progress.daily.goal - progress.daily.xp)} to go`
                : "No tasks planned"}
          </span>
          <div
            aria-label={`Today: ${progress.daily.xp} of ${progress.daily.goal} points`}
            aria-valuemax={Math.max(progress.daily.goal, 1)}
            aria-valuemin={0}
            aria-valuenow={Math.max(
              0,
              Math.min(progress.daily.xp, progress.daily.goal),
            )}
            className="pg-meter pg-meter--small"
            role="progressbar"
          >
            <MeterFill percent={progress.daily.percent} />
          </div>
        </section>
        <section
          aria-labelledby="pg-streak-heading"
          className="pg-card pg-tile"
          data-active={progress.currentStreak > 0}
        >
          <div className="pg-tile__top">
            <h2 className="pg-tile__label" id="pg-streak-heading">
              Streak
            </h2>
            {progress.bestStreak > 0 ? (
              <span className="pg-tile__best">Best {progress.bestStreak}</span>
            ) : null}
          </div>
          <p className="pg-tile__value pg-tile__value--streak">
            <StreakFlame streak={progress.currentStreak} />
            {progress.currentStreak}{" "}
            {progress.currentStreak === 1 ? "day" : "days"}
          </p>
          {/* This week's days: orange where something was finished. */}
          <ol aria-label="This week" className="pg-streak-days">
            {weekDays.map((day, index) => {
              const future = Boolean(today) && day.date > today
              const state = future
                ? "ahead"
                : day.keptStreak
                  ? "done"
                  : "missed"
              return (
                <li
                  aria-label={`${formatLocalDate(day.date)}: ${
                    state === "done"
                      ? "kept"
                      : state === "ahead"
                        ? "still to come"
                        : "nothing finished"
                  }`}
                  data-state={state}
                  key={day.date}
                >
                  <span>
                    {state === "done" ? (
                      <Check aria-hidden="true" size={10} strokeWidth={3.4} />
                    ) : null}
                  </span>
                  {"MTWTFSS"[index]}
                </li>
              )
            })}
          </ol>
        </section>
      </div>

      <section aria-labelledby="pg-wins-heading" className="pg-wins">
        <h2 className="pg-wins__title" id="pg-wins-heading">
          Recent wins
        </h2>
        {progress.history.length === 0 ? (
          <p className="pg-card pg-wins__empty">
            <span className="pg-win-icon">
              <CircleCheck aria-hidden="true" size={20} />
            </span>
            Completed tasks and their points will appear here.
          </p>
        ) : (
          <ProgressShowMore hiddenCount={hiddenWins}>
            {[...historyByDate].map(([localDate, entries]) => {
              const total = entries.reduce(
                (sum, entry) => sum + entry.xpDelta,
                0,
              )
              const firstIndex = progress.history.indexOf(entries[0]!)
              const allHidden = firstIndex >= winsShown
              const dayLabel =
                localDate === today
                  ? "Today"
                  : localDate === yesterday
                    ? "Yesterday"
                    : formatLocalDate(localDate)
              return (
                <section
                  aria-label={`${dayLabel}, ${signed(total)} points`}
                  className="pg-wins__day"
                  data-extra={allHidden || undefined}
                  key={localDate}
                >
                  <div className="pg-wins__day-head">
                    <h3>{dayLabel}</h3>
                    <span data-positive={total >= 0}>
                      {signed(total)} points
                    </span>
                  </div>
                  <ol className="pg-card pg-wins__list">
                    {entries.map((entry, index) => (
                      <li
                        data-extra={
                          firstIndex + index >= winsShown || undefined
                        }
                        data-positive={
                          entry.reason === "quest_completion" ||
                          entry.xpDelta > 0
                        }
                        key={`${entry.occurredAt}-${entry.reason}-${index}`}
                      >
                        <span className="pg-win-icon">
                          {entry.reason === "quest_completion" ||
                          entry.xpDelta > 0 ? (
                            <Check
                              aria-hidden="true"
                              size={16}
                              strokeWidth={2.8}
                            />
                          ) : (
                            <RotateCcw aria-hidden="true" size={15} />
                          )}
                        </span>
                        <div>
                          {entry.questId ? (
                            <Link
                              href={questHomeHref(
                                entry.questId,
                                entry.earnedForLocalDate,
                              )}
                            >
                              {entry.questTitle}
                            </Link>
                          ) : (
                            <span>{entry.questTitle}</span>
                          )}
                          <span>
                            {historyLabels[entry.reason]}
                            {entry.reason === "quest_completion" &&
                              entry.xpDelta === 0 &&
                              " · No points"}
                            {entry.reason === "quest_completion" &&
                              entry.xpDelta > 0 &&
                              entry.xpDelta <
                                calculateQuestXp(entry.priority) &&
                              ` · ${calculateQuestXp(entry.priority)} base XP`}
                            {" · "}
                            <time dateTime={entry.occurredAt}>
                              {timeOfDay(entry.occurredAt, progress.timezone)}
                            </time>
                          </span>
                        </div>
                        {(entry.xpDelta !== 0 ||
                          entry.reason !== "quest_completion") && (
                          <strong>{signed(entry.xpDelta)}</strong>
                        )}
                      </li>
                    ))}
                  </ol>
                </section>
              )
            })}
          </ProgressShowMore>
        )}
      </section>
    </div>
  )
}

function CheckIcon() {
  return (
    <svg
      aria-hidden="true"
      className="pg-tile__check"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={3}
      viewBox="0 0 24 24"
    >
      <path d="m5 12 5 5 9-10" />
    </svg>
  )
}
