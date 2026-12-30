import type { TimerMode } from "@/features/timer/domain/types"
export type { TimerMode } from "@/features/timer/domain/types"

export type TimerPreset = Readonly<{
  defaultSubject: string
  durationMinutes: number
  id: TimerMode
  label: string
  placeholder: string
}>

export const timerPresets: readonly TimerPreset[] = [
  {
    defaultSubject: "Pomodoro focus block",
    durationMinutes: 25,
    id: "pomodoro",
    label: "25m Pomodoro",
    placeholder: "e.g. Solve physics problems",
  },
  {
    defaultSubject: "Deep work session",
    durationMinutes: 50,
    id: "deep-work",
    label: "50m Deep Work",
    placeholder: "e.g. Write architecture draft",
  },
  {
    defaultSubject: "Short break & stretch",
    durationMinutes: 5,
    id: "short-break",
    label: "5m Break",
    placeholder: "e.g. Water, stretch & tea",
  },
  {
    defaultSubject: "Open focus session",
    durationMinutes: 0,
    id: "stopwatch",
    label: "Stopwatch",
    placeholder: "e.g. Read chapter four",
  },
] as const

/** The short names the mode switch shows (the Timer page and its loading
 * screen). */
export const timerModeNames: Readonly<Record<TimerMode, string>> = {
  "deep-work": "Deep work",
  pomodoro: "Pomodoro",
  "short-break": "Break",
  stopwatch: "Stopwatch",
}

/** What Start says for each mode. */
export function timerStartLabel(mode: TimerMode): string {
  return mode === "stopwatch"
    ? "Start stopwatch"
    : mode === "short-break"
      ? "Start break"
      : `Start ${timerModeNames[mode]}`
}

const preferredModeKey = "traketo:preferred-timer-mode"
const sessionModePrefix = "traketo:timer-mode:"

const defaultPreset: TimerPreset = timerPresets[0]!

export function getPresetById(mode: TimerMode): TimerPreset {
  return timerPresets.find((preset) => preset.id === mode) ?? defaultPreset
}

export function getPreferredMode(): TimerMode {
  if (typeof window === "undefined") return "pomodoro"
  try {
    const saved = window.localStorage.getItem(preferredModeKey)
    if (
      saved === "pomodoro" ||
      saved === "deep-work" ||
      saved === "short-break" ||
      saved === "stopwatch"
    ) {
      return saved
    }
  } catch {
    // Ignore localStorage access restrictions
  }
  return "pomodoro"
}

export function setPreferredMode(mode: TimerMode): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(preferredModeKey, mode)
  } catch {
    // Ignore localStorage access restrictions
  }
}

export function getSessionMode(sessionId?: string): TimerMode {
  if (typeof window === "undefined" || !sessionId) return getPreferredMode()
  try {
    const saved = window.localStorage.getItem(
      `${sessionModePrefix}${sessionId}`,
    )
    if (
      saved === "pomodoro" ||
      saved === "deep-work" ||
      saved === "short-break" ||
      saved === "stopwatch"
    ) {
      return saved
    }
  } catch {
    // Ignore localStorage access restrictions
  }
  return getPreferredMode()
}

export function setSessionMode(sessionId: string, mode: TimerMode): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(`${sessionModePrefix}${sessionId}`, mode)
    // A break is a pause between focus blocks, not a new default: the next
    // visit should open on the focus mode, not on Break.
    if (mode !== "short-break") setPreferredMode(mode)
  } catch {
    // Ignore localStorage access restrictions
  }
}

export function clearSessionMode(sessionId: string): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem(`${sessionModePrefix}${sessionId}`)
    window.localStorage.removeItem(`${sessionLengthPrefix}${sessionId}`)
  } catch {
    // Ignore localStorage access restrictions
  }
}

/* ---- Length --------------------------------------------------------------
   Each countdown's length can be set with − and +: focus blocks in 5 minute
   steps from 5 to 180, breaks a minute at a time from 1 to 30. The chosen
   length is kept per mode, and each started session keeps its own. */

const preferredLengthPrefix = "traketo:timer-length:"
const sessionLengthPrefix = "traketo:timer-session-length:"

export type LengthLimits = Readonly<{ max: number; min: number; step: number }>

export function lengthLimits(mode: TimerMode): LengthLimits {
  return mode === "short-break"
    ? { max: 30, min: 1, step: 1 }
    : { max: 180, min: 5, step: 5 }
}

function validLength(mode: TimerMode, value: unknown): number | null {
  const minutes = Number(value)
  const { max, min } = lengthLimits(mode)
  return Number.isInteger(minutes) && minutes >= min && minutes <= max
    ? minutes
    : null
}

/** Minutes a new countdown in this mode lasts (0 for the stopwatch). */
export function getPreferredLength(mode: TimerMode): number {
  const preset = getPresetById(mode)
  if (preset.durationMinutes === 0 || typeof window === "undefined") {
    return preset.durationMinutes
  }
  try {
    return (
      validLength(
        mode,
        window.localStorage.getItem(`${preferredLengthPrefix}${mode}`),
      ) ?? preset.durationMinutes
    )
  } catch {
    return preset.durationMinutes
  }
}

export function setPreferredLength(mode: TimerMode, minutes: number): void {
  if (typeof window === "undefined" || validLength(mode, minutes) === null) {
    return
  }
  try {
    window.localStorage.setItem(
      `${preferredLengthPrefix}${mode}`,
      String(minutes),
    )
  } catch {
    // Ignore localStorage access restrictions
  }
}

/** Minutes the running session was started for. */
export function getSessionLength(sessionId: string, mode: TimerMode): number {
  const preset = getPresetById(mode)
  if (preset.durationMinutes === 0 || typeof window === "undefined") {
    return preset.durationMinutes
  }
  try {
    return (
      validLength(
        mode,
        window.localStorage.getItem(`${sessionLengthPrefix}${sessionId}`),
      ) ?? preset.durationMinutes
    )
  } catch {
    return preset.durationMinutes
  }
}

export function setSessionLength(sessionId: string, minutes: number): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(
      `${sessionLengthPrefix}${sessionId}`,
      String(minutes),
    )
  } catch {
    // Ignore localStorage access restrictions
  }
}

export function clearLegacyTimerSubjects(): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.removeItem("traketo:timer-recent-subjects")
  } catch {
    // Ignore localStorage access restrictions
  }
}

export function playTimerChime(): void {
  if (typeof window === "undefined") return
  try {
    const AudioContextClass =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext
    if (!AudioContextClass) return
    const context = new AudioContextClass()
    const now = context.currentTime

    // Gentle 3-note ascending melodic chime (C5 -> E5 -> G5)
    const frequencies = [523.25, 659.25, 783.99]
    frequencies.forEach((freq, index) => {
      const osc = context.createOscillator()
      const gain = context.createGain()
      const startTime = now + index * 0.14
      osc.type = "sine"
      osc.frequency.setValueAtTime(freq, startTime)
      gain.gain.setValueAtTime(0.12, startTime)
      gain.gain.exponentialRampToValueAtTime(0.001, startTime + 0.42)
      osc.connect(gain)
      gain.connect(context.destination)
      osc.start(startTime)
      osc.stop(startTime + 0.45)
    })
  } catch {
    // Audio autoplay restrictions or headless environment
  }
}

/* ---- Everything this device remembers, read in one go -------------------
   The Timer page and its loading screen read these as they first draw (in
   the browser), so the page arrives in your mode and length instead of
   showing Pomodoro and then switching. */

export type DeviceTimerPrefs = Readonly<{
  /** The mode to show: the running session's, else the one last chosen. */
  mode: TimerMode
  /** Each countdown's chosen length, in minutes. */
  lengths: Readonly<Record<TimerMode, number>>
  /** The running session's own length, when one is running. */
  sessionMinutes: number | null
  /** Whether this device holds a running session's settings. */
  hasSession: boolean
}>

function sessionKeys(): string[] {
  const keys: string[] = []
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index)
    if (
      key &&
      (key.startsWith(sessionModePrefix) || key.startsWith(sessionLengthPrefix))
    ) {
      keys.push(key)
    }
  }
  return keys
}

export function readDeviceTimerPrefs(sessionId?: string): DeviceTimerPrefs {
  const mode = sessionId ? getSessionMode(sessionId) : getPreferredMode()
  let hasSession = false
  try {
    hasSession =
      typeof window !== "undefined" &&
      sessionKeys().some((key) => key.startsWith(sessionModePrefix))
  } catch {
    hasSession = false
  }
  return {
    hasSession,
    lengths: Object.fromEntries(
      timerPresets.map((preset) => [preset.id, getPreferredLength(preset.id)]),
    ) as Record<TimerMode, number>,
    mode,
    sessionMinutes: sessionId ? getSessionLength(sessionId, mode) : null,
  }
}

/**
 * Drops the settings of sessions that are no longer running (finished here
 * long ago, or on another device), keeping only `keepId`'s.
 */
export function pruneSessionSettings(keepId?: string): void {
  if (typeof window === "undefined") return
  clearLegacyTimerSubjects()
  try {
    for (const key of sessionKeys()) {
      if (!keepId || !key.endsWith(`:${keepId}`)) {
        window.localStorage.removeItem(key)
      }
    }
  } catch {
    // Ignore localStorage access restrictions
  }
}
