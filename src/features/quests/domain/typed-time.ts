/**
 * Reading a time someone typed into a From / To box: "426", "4:26",
 * "4.26p", "16:26", "4pm". Hours and minutes come back with whether
 * AM/PM was said outright or 24-hour time was used, so the caller can
 * decide the meridiem only when the typing left it open.
 */
export type TypedTime = Readonly<{
  hours: number
  minutes: number
  /** "am" / "pm" when the text said so. */
  meridiem: "am" | "pm" | null
  /** 0:xx, 13:xx–23:xx or a leading zero ("04:26"): no AM/PM to guess. */
  twentyFourHour: boolean
}>

export function parseTypedTime(text: string): TypedTime | null {
  const raw = text.trim().toLowerCase().replace(/\s+/gu, "")
  const match = /^([\d:.]+)(a|am|p|pm)?$/u.exec(raw)
  if (!match) return null
  const body = match[1] ?? ""
  const meridiem = match[2] ? (match[2].startsWith("p") ? "pm" : "am") : null

  let hourText: string
  let minuteText: string
  const parts = body.split(/[:.]/u)
  if (parts.length === 2) {
    hourText = parts[0] ?? ""
    minuteText = parts[1] ?? ""
    if (!hourText || minuteText.length !== 2) return null
  } else if (parts.length === 1 && /^\d{1,4}$/u.test(body)) {
    if (body.length <= 2) {
      hourText = body
      minuteText = "00"
    } else if (body.length === 3) {
      hourText = body.slice(0, 1)
      minuteText = body.slice(1)
    } else {
      hourText = body.slice(0, 2)
      minuteText = body.slice(2)
    }
  } else {
    return null
  }

  if (!/^\d{1,2}$/u.test(hourText) || !/^\d{2}$/u.test(minuteText)) return null
  const hours = Number(hourText)
  const minutes = Number(minuteText)
  if (minutes > 59) return null
  if (meridiem) {
    if (hours < 1 || hours > 12) return null
  } else if (hours > 23) {
    return null
  }

  return {
    hours,
    meridiem,
    minutes,
    twentyFourHour:
      !meridiem &&
      (hours === 0 ||
        hours > 12 ||
        (hourText.length === 2 && hourText[0] === "0")),
  }
}

/** The 24-hour hour for a typed time read as AM or PM. */
export function hourAs(time: TypedTime, pm: boolean): number {
  return (time.hours % 12) + (pm ? 12 : 0)
}

/** "16:05" → { text: "4:05", pm: true }; "00:30" → { text: "12:30", pm: false }. */
export function twelveHour(value: string): { pm: boolean; text: string } {
  const [hourText = "0", minuteText = "00"] = value.split(":")
  const hours = Number(hourText)
  const shown = hours % 12 === 0 ? 12 : hours % 12
  return { pm: hours >= 12, text: `${shown}:${minuteText}` }
}

export function hhmm(hours: number, minutes: number): string {
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
}
