/** What /api/shell/status returns: the bottom bar's signals. */
export type ShellStatus = Readonly<{
  /** Today's missed tasks, as on Today's Missed list. */
  missedToday: number
  serverNow: string
  timer: Readonly<{
    accumulatedMs: number
    durationMinutes?: number | null
    id: string
    lastStartedAt: string | null
    mode?: TimerMode | null
    status: "paused" | "running"
  }> | null
}>
import type { TimerMode } from "@/features/timer/domain/types"
