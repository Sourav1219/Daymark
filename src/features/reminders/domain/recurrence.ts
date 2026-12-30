import { DateTime } from "luxon"
import { datetime, RRule } from "rrule"

import { isValidTimezone } from "@/features/reminders/domain/timezone"

const supportedFrequencies = new Set([
  RRule.DAILY,
  RRule.WEEKLY,
  RRule.MONTHLY,
  RRule.YEARLY,
])

export class RecurrenceRuleError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "RecurrenceRuleError"
  }
}

function floatingDate(value: DateTime): Date {
  return datetime(
    value.year,
    value.month,
    value.day,
    value.hour,
    value.minute,
    value.second,
  )
}

function asZonedFloating(instant: Date, timezone: string): Date {
  return floatingDate(
    DateTime.fromJSDate(instant, { zone: "utc" }).setZone(timezone),
  )
}

function floatingToInstant(value: Date, timezone: string): Date {
  const requested = {
    day: value.getUTCDate(),
    hour: value.getUTCHours(),
    millisecond: value.getUTCMilliseconds(),
    minute: value.getUTCMinutes(),
    month: value.getUTCMonth() + 1,
    second: value.getUTCSeconds(),
    year: value.getUTCFullYear(),
  }
  const zoned = DateTime.fromObject(requested, { zone: timezone })

  // Luxon normalizes spring-forward gaps (for example 02:30 to 03:30)
  // instead of marking them invalid. Round-trip every wall-clock component so
  // recurrence generation never silently changes the requested local time.
  if (
    !zoned.isValid ||
    zoned.year !== requested.year ||
    zoned.month !== requested.month ||
    zoned.day !== requested.day ||
    zoned.hour !== requested.hour ||
    zoned.minute !== requested.minute ||
    zoned.second !== requested.second ||
    zoned.millisecond !== requested.millisecond
  ) {
    throw new RecurrenceRuleError(
      "The recurrence falls on an invalid local time.",
    )
  }

  return zoned.toUTC().toJSDate()
}

export function normalizeRecurrenceRule(input: string): string {
  const value = input.trim().toUpperCase()

  if (!value) return ""
  if (value.length > 512 || /[\r\n]/u.test(value)) {
    throw new RecurrenceRuleError(
      "Use one RRULE line of 512 characters or fewer.",
    )
  }

  const ruleText = value.startsWith("RRULE:") ? value.slice(6) : value

  try {
    const options = RRule.parseString(ruleText)

    if (options.freq === undefined || !supportedFrequencies.has(options.freq)) {
      throw new RecurrenceRuleError(
        "Recurring tasks support daily, weekly, monthly, or yearly rules.",
      )
    }

    if (
      options.count !== null &&
      options.count !== undefined &&
      (options.count < 1 || options.count > 10_000)
    ) {
      throw new RecurrenceRuleError(
        "A recurrence COUNT must be between 1 and 10,000.",
      )
    }

    return new RRule(options).toString()
  } catch (error) {
    if (error instanceof RecurrenceRuleError) throw error
    throw new RecurrenceRuleError("Enter a valid RFC 5545 recurrence rule.")
  }
}

export function calculateNextOccurrence(
  recurrenceRule: string,
  timezone: string,
  anchor: Date,
  after: Date = anchor,
): Date | null {
  return (
    calculateNextSeriesOccurrence(recurrenceRule, timezone, anchor, after)
      ?.at ?? null
  )
}

export function calculateNextSeriesOccurrence(
  recurrenceRule: string,
  timezone: string,
  anchor: Date,
  after: Date,
  sequence = 0,
): Readonly<{ at: Date; sequence: number }> | null {
  if (!isValidTimezone(timezone)) {
    throw new RecurrenceRuleError("Choose a valid IANA timezone.")
  }

  const normalized = normalizeRecurrenceRule(recurrenceRule)
  if (!normalized) return null

  const parsed = RRule.parseString(normalized.replace(/^RRULE:/u, ""))
  const floatingAnchor = asZonedFloating(anchor, timezone)
  const floatingAfter = asZonedFloating(after, timezone)
  const rule = new RRule({
    ...parsed,
    count: null,
    dtstart: floatingAnchor,
    tzid: null,
    until: parsed.until ? asZonedFloating(parsed.until, timezone) : null,
  })

  function occurrenceInstant(candidate: Date) {
    try {
      return floatingToInstant(candidate, timezone)
    } catch (error) {
      if (!(error instanceof RecurrenceRuleError)) throw error
      // Keep the requested wall-clock time after a spring-forward gap.
      return null
    }
  }

  const count = parsed.count
  if (count != null) {
    if (sequence + 1 >= count) return null
    let index = sequence
    let result: { at: Date; sequence: number } | null = null
    rule.all((candidate) => {
      if (candidate <= floatingAnchor) return true
      const at = occurrenceInstant(candidate)
      if (!at) return true
      index += 1
      if (index >= count) return false
      if (at <= after) return true
      result = { at, sequence: index }
      return false
    })
    return result
  }

  let next = rule.after(
    floatingAfter > floatingAnchor ? floatingAfter : floatingAnchor,
    false,
  )
  while (next) {
    const at = occurrenceInstant(next)
    if (at && at > after) return { at, sequence: sequence + 1 }
    next = rule.after(next, false)
  }

  return null
}
