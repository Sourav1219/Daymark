/**
 * Zone every new workspace and user starts on. Keep this in sync with the
 * `timezone` column defaults in the workspaces and user_settings schemas.
 */
export const defaultTimezone = "UTC"

export function isValidTimezone(timezone: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: timezone }).format()
    return true
  } catch {
    return false
  }
}

/**
 * Short label for a zone, for badges and field labels: "IST", "UTC", "GMT-4".
 * en-IN is used deliberately so India Standard Time reads as "IST" instead of
 * the "GMT+5:30" that en-US produces. Falls back to the IANA name.
 */
export function timezoneAbbreviation(timezone: string): string {
  if (!isValidTimezone(timezone)) return timezone

  const label = new Intl.DateTimeFormat("en-IN", {
    timeZone: timezone,
    timeZoneName: "short",
  })
    .formatToParts(new Date())
    .find(({ type }) => type === "timeZoneName")?.value

  return label ?? timezone
}

/**
 * ICU still lists some zones under their legacy names (Asia/Calcutta). Show
 * the current IANA names people recognise; both resolve to the same rules.
 */
const modernTimezoneNames: Readonly<Record<string, string>> = {
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
  "America/Godthab": "America/Nuuk",
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Atlantic/Faeroe": "Atlantic/Faroe",
  "Europe/Kiev": "Europe/Kyiv",
  "Pacific/Enderbury": "Pacific/Kanton",
}

export function modernTimezone(zone: string) {
  return modernTimezoneNames[zone] ?? zone
}

export function timezoneOffsetLabel(timezone: string, at: Date): string {
  const offset = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "longOffset",
  })
    .formatToParts(at)
    .find(({ type }) => type === "timeZoneName")?.value
  // "GMT" alone means a zero offset.
  return offset === "GMT" || !offset ? "GMT+00:00" : offset
}

/**
 * Every IANA zone the runtime knows, labelled with its current UTC offset,
 * for a timezone picker. Always includes UTC and the given current zone, so
 * the saved value is selectable even if the runtime list omits it.
 */
export function listTimezoneOptions(
  current: string,
  at: Date = new Date(),
): readonly Readonly<{ label: string; value: string }>[] {
  const zones = new Set<string>(
    (typeof Intl.supportedValuesOf === "function"
      ? Intl.supportedValuesOf("timeZone")
      : []
    ).map(modernTimezone),
  )
  zones.add(defaultTimezone)
  if (isValidTimezone(current)) zones.add(current)

  return [...zones]
    .sort((left, right) => left.localeCompare(right))
    .map((zone) => ({
      label: `${zone.replaceAll("_", " ")} (${timezoneOffsetLabel(zone, at)})`,
      value: zone,
    }))
}

export function parseZonedLocalDateTime(
  value: string,
  timezone: string,
): Date | null {
  if (!isValidTimezone(timezone)) return null

  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/u.exec(value)
  if (!match) return null

  const requested = {
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
    month: Number(match[2]),
    year: Number(match[1]),
  }
  const nominalUtc = Date.UTC(
    requested.year,
    requested.month - 1,
    requested.day,
    requested.hour,
    requested.minute,
  )
  const nominal = new Date(nominalUtc)
  if (
    nominal.getUTCFullYear() !== requested.year ||
    nominal.getUTCMonth() + 1 !== requested.month ||
    nominal.getUTCDate() !== requested.day ||
    requested.hour > 23 ||
    requested.minute > 59
  ) {
    return null
  }

  // Resolve the zone offset as a fixed point. The final round-trip rejects
  // spring-forward gaps instead of silently normalising them.
  let candidate = nominalUtc
  for (let iteration = 0; iteration < 4; iteration += 1) {
    const parts = zonedParts(new Date(candidate), timezone)
    const representedUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
    )
    const next = nominalUtc - (representedUtc - candidate)
    if (next === candidate) break
    candidate = next
  }

  const roundTrip = zonedParts(new Date(candidate), timezone)
  return roundTrip.year === requested.year &&
    roundTrip.month === requested.month &&
    roundTrip.day === requested.day &&
    roundTrip.hour === requested.hour &&
    roundTrip.minute === requested.minute
    ? new Date(candidate)
    : null
}

const zonedPartsFormatters = new Map<string, Intl.DateTimeFormat>()

function zonedParts(instant: Date, timezone: string) {
  let formatter = zonedPartsFormatters.get(timezone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US-u-ca-gregory-nu-latn", {
      day: "2-digit",
      hour: "2-digit",
      hour12: false,
      minute: "2-digit",
      month: "2-digit",
      timeZone: timezone,
      year: "numeric",
    })
    zonedPartsFormatters.set(timezone, formatter)
  }
  const values = Object.fromEntries(
    formatter
      .formatToParts(instant)
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, Number(part.value)]),
  )
  return {
    day: values.day ?? 1,
    hour: values.hour === 24 ? 0 : (values.hour ?? 0),
    minute: values.minute ?? 0,
    month: values.month ?? 1,
    year: values.year ?? 1970,
  }
}

export function formatZonedLocalInput(
  value: string | Date | null | undefined,
  timezone: string,
): string {
  if (!value) return ""
  const instant = typeof value === "string" ? new Date(value) : value

  const parts = zonedParts(instant, timezone)
  const pad = (part: number) => String(part).padStart(2, "0")
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}T${pad(parts.hour)}:${pad(parts.minute)}`
}

export function formatZonedDateTime(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    month: "short",
    timeZone: timezone,
    timeZoneName: "short",
    year: "numeric",
  }).format(value)
}

export function isSameZonedDate(
  left: Date,
  right: Date,
  timezone: string,
): boolean {
  const leftParts = zonedParts(left, timezone)
  const rightParts = zonedParts(right, timezone)

  return (
    leftParts.year === rightParts.year &&
    leftParts.month === rightParts.month &&
    leftParts.day === rightParts.day
  )
}

export function addMinutesToLocalTime(
  time: string,
  minutes = 1,
): string | null {
  if (!time) return null
  const [h, m] = time.split(":").map(Number)
  if (
    h === undefined ||
    m === undefined ||
    Number.isNaN(h) ||
    Number.isNaN(m)
  ) {
    return null
  }
  const total = h * 60 + m + minutes
  if (total >= 24 * 60) return null
  const nextH = Math.floor(total / 60)
  const nextM = total % 60
  return `${String(nextH).padStart(2, "0")}:${String(nextM).padStart(2, "0")}`
}

export function addDaysToLocalDate(dateStr: string, days = 1): string {
  if (!dateStr) return ""
  const [y, m, d] = dateStr.split("-").map(Number)
  if (!y || !m || !d) return dateStr
  const dt = new Date(y, m - 1, d + days, 12)
  const pad = (n: number) => String(n).padStart(2, "0")
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`
}
