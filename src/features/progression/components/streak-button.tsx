"use client"

import { RollingNumber } from "@/components/system/rolling-number"
import type { StreakDetails } from "@/features/progression/queries/progression-query-service"
import { useStreakCelebration } from "@/features/quests/components/task-completion-celebration-provider"

import { StreakFlame } from "./streak-flame"

export function StreakButton({
  streak,
  streakDetails,
}: Readonly<{ streak: number; streakDetails?: StreakDetails | undefined }>) {
  const showStreak = useStreakCelebration()

  return (
    <button
      aria-label={`View ${streak} day streak`}
      className="today-streak"
      data-lit={streak > 0}
      onClick={() => showStreak(streak, streakDetails)}
      type="button"
    >
      <StreakFlame streak={streak} />
      <RollingNumber value={streak} />
    </button>
  )
}
