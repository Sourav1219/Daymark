export function formatDate(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    day: "numeric",
    month: "short",
    timeZone: timezone,
    year: "numeric",
  }).format(date)
}

/**
 * Formats a Date as a time string in the given timezone.
 * Example: "2:30 PM"
 */
export function formatTime(date: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    hour12: true,
    minute: "2-digit",
    timeZone: timezone,
  }).format(date)
}

/**
 * Formats a local ISO date string ("2026-08-21") as a human-readable label.
 * Interprets the date at noon UTC to avoid timezone-shifting the date itself.
 * Example: "21 Aug 2026"
 */
export function formatLocalDate(localDate: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
    year: "numeric",
  }).format(new Date(`${localDate}T12:00:00Z`))
}
