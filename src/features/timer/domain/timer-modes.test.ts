import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  clearSessionMode,
  getPreferredMode,
  getPresetById,
  getSessionMode,
  playTimerChime,
  pruneSessionSettings,
  readDeviceTimerPrefs,
  setPreferredLength,
  setPreferredMode,
  setSessionLength,
  setSessionMode,
  timerPresets,
} from "@/features/timer/domain/timer-modes"

describe("timer-modes", () => {
  beforeEach(() => {
    const values = new Map<string, string>()
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        clear: () => values.clear(),
        getItem: (key: string) => values.get(key) ?? null,
        removeItem: (key: string) => values.delete(key),
        setItem: (key: string, value: string) => values.set(key, value),
      },
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("exposes standard Pomodoro, Deep Work, Break, and Stopwatch presets", () => {
    const ids = timerPresets.map((preset) => preset.id)
    expect(ids).toEqual(["pomodoro", "deep-work", "short-break", "stopwatch"])
    expect(getPresetById("pomodoro").durationMinutes).toBe(25)
    expect(getPresetById("deep-work").durationMinutes).toBe(50)
    expect(getPresetById("short-break").durationMinutes).toBe(5)
    expect(getPresetById("stopwatch").durationMinutes).toBe(0)
  })

  it("falls back to default preset for unknown mode", () => {
    // @ts-expect-error testing invalid mode fallback
    expect(getPresetById("unknown")).toEqual(timerPresets[0])
  })

  it("persists and reads preferred mode from localStorage", () => {
    expect(getPreferredMode()).toBe("pomodoro")

    setPreferredMode("deep-work")
    expect(getPreferredMode()).toBe("deep-work")

    setPreferredMode("stopwatch")
    expect(getPreferredMode()).toBe("stopwatch")
  })

  it("persists and manages session mode per session id", () => {
    const sessionId = "session-123"
    setSessionMode(sessionId, "deep-work")
    expect(getSessionMode(sessionId)).toBe("deep-work")

    clearSessionMode(sessionId)
    expect(getSessionMode(sessionId)).toBe("deep-work") // falls back to preferred
  })

  it("executes playTimerChime safely without throwing", () => {
    expect(() => playTimerChime()).not.toThrow()
  })

  it("keeps a break from becoming the mode the Timer opens on", () => {
    setSessionMode("focus-1", "deep-work")
    setSessionMode("break-1", "short-break")

    expect(getSessionMode("break-1")).toBe("short-break")
    expect(getPreferredMode()).toBe("deep-work")
  })

  it("reads everything this device remembers in one go", () => {
    setPreferredMode("stopwatch")
    setPreferredLength("pomodoro", 40)
    expect(readDeviceTimerPrefs()).toEqual(
      expect.objectContaining({
        mode: "stopwatch",
        sessionMinutes: null,
      }),
    )
    expect(readDeviceTimerPrefs().lengths.pomodoro).toBe(40)

    setSessionMode("run-1", "deep-work")
    setSessionLength("run-1", 30)
    expect(readDeviceTimerPrefs("run-1")).toEqual(
      expect.objectContaining({ mode: "deep-work", sessionMinutes: 30 }),
    )
  })

  it("drops the settings of sessions that are no longer running", () => {
    const values = new Map<string, string>()
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: {
        getItem: (key: string) => values.get(key) ?? null,
        key: (index: number) => [...values.keys()][index] ?? null,
        get length() {
          return values.size
        },
        removeItem: (key: string) => values.delete(key),
        setItem: (key: string, value: string) => values.set(key, value),
      },
    })
    setSessionMode("old", "pomodoro")
    setSessionLength("old", 25)
    setSessionMode("live", "stopwatch")
    expect(readDeviceTimerPrefs().hasSession).toBe(true)

    pruneSessionSettings("live")
    expect(getSessionMode("live")).toBe("stopwatch")
    expect(values.has("traketo:timer-mode:old")).toBe(false)
    expect(values.has("traketo:timer-session-length:old")).toBe(false)

    pruneSessionSettings()
    expect(readDeviceTimerPrefs().hasSession).toBe(false)
    expect(getPreferredMode()).toBe("stopwatch")
  })
})
