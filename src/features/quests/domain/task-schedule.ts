import {
  formatZonedLocalInput,
  parseZonedLocalDateTime,
} from "@/features/reminders/domain/timezone"

/** A start at or after the due time moves the deadline one elapsed hour ahead. */
export function adjustTaskSchedule(
  schedule: { startAt: string; dueAt: string },
  timezone: string,
) {
  const { startAt, dueAt } = schedule
  if (!startAt || !dueAt || dueAt > startAt) return schedule
  const start = parseZonedLocalDateTime(startAt, timezone)
  if (!start) return schedule
  return {
    startAt,
    dueAt: formatZonedLocalInput(
      new Date(start.getTime() + 60 * 60_000),
      timezone,
    ),
  }
}
