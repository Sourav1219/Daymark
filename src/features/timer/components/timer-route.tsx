"use client"

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
} from "react"
import {
  Check,
  Coffee,
  Maximize2,
  Minimize2,
  Minus,
  Pause,
  Pencil,
  PencilLine,
  Play,
  Plus,
  RotateCcw,
  Square,
  Users,
  X,
} from "lucide-react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { useBrowserRender } from "@/lib/hooks/use-browser-render"
import "@/app/styles/progress-page.css"
import "@/app/styles/timer-page.css"
import { getLocalDayWindow } from "@/features/quests/domain/today-window"
import {
  clearSessionMode,
  getPresetById,
  lengthLimits,
  playTimerChime,
  pruneSessionSettings,
  readDeviceTimerPrefs,
  setPreferredLength,
  setPreferredMode,
  setSessionLength,
  setSessionMode,
  timerModeNames,
  timerStartLabel,
  timerPresets,
  type TimerMode,
} from "@/features/timer/domain/timer-modes"
import {
  cancelTimerNotification,
  requestNotificationPermission,
  scheduleTimerNotification,
  triggerHaptic,
} from "@/lib/platform/platform-bridge"
import {
  editTimerSubjectAction,
  pauseTimerAction,
  resumeTimerAction,
  startTimerAction,
  stopTimerAction,
} from "@/features/timer/application/actions"
import { trackRunningTimer } from "@/features/timer/components/timer-lifecycle-boundary"
import { GroupStudyPanel } from "@/features/timer/components/group-study-panel"
import {
  GroupStudyNotice,
  type GroupStudyNoticeState,
} from "@/features/timer/components/group-study-notice"
import {
  TimerSessionPill,
  type TimerSessionNotice,
} from "@/features/timer/components/timer-session-popup"
import { calculateTimerElapsedMs } from "@/features/timer/domain/timer"
import type {
  TimerDashboardView,
  TimerSessionView,
} from "@/features/timer/domain/types"

const secondMs = 1000
const minuteMs = 60 * secondMs

/** The wall clock, read only from event handlers (taps on Pause, Finish,
 * Take a break), never while rendering. */
function wallClockNow() {
  return Date.now()
}

function elapsedAt(
  session: TimerSessionView,
  now: number,
  serverOffset: number,
) {
  return calculateTimerElapsedMs({
    accumulatedMs: session.accumulatedMs,
    lastStartedAt: session.lastStartedAt,
    nowMs: now + serverOffset,
    status: session.status,
  })
}

/** "25:00", or "1:05:12" once past an hour. */
function formatClock(milliseconds: number) {
  const seconds = Math.floor(Math.max(0, milliseconds) / secondMs)
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  const remainder = String(seconds % 60).padStart(2, "0")
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${remainder}`
    : `${String(minutes).padStart(2, "0")}:${remainder}`
}

/**
 * The time in a ring: it fills as a countdown runs (each hour, for the
 * stopwatch), turns green once the target is passed, and greys while paused.
 */
function TimerRing({
  caption,
  isOvertime,
  label,
  milliseconds,
  progress,
  state,
}: Readonly<{
  caption: string
  isOvertime: boolean
  /** What the time is, for screen readers. */
  label: string
  milliseconds: number
  /** 0 to 1. */
  progress: number
  state: "paused" | "ready" | "running"
}>) {
  const clock = `${isOvertime ? "+" : ""}${formatClock(milliseconds)}`
  const filled = Math.min(100, Math.max(0, progress * 100))

  return (
    <div className="tp-ring" data-overtime={isOvertime} data-state={state}>
      <svg aria-hidden="true" viewBox="0 0 240 240">
        <circle className="tp-ring__track" cx="120" cy="120" r="110" />
        {filled > 0 ? (
          <circle
            className="tp-ring__arc"
            cx="120"
            cy="120"
            pathLength={100}
            r="110"
            strokeDasharray={`${filled} 100`}
          />
        ) : null}
        <circle
          className="tp-ring__marker"
          cx="230"
          cy="120"
          r="6.8"
          style={{ transform: `rotate(${filled / 100}turn)` }}
        />
      </svg>
      <div className="tp-ring__face">
        <span
          aria-label={`${label} ${clock}`}
          aria-live="off"
          className="tp-ring__time"
          data-long={clock.length > 6}
          role="timer"
        >
          {clock}
        </span>
        <span className="tp-ring__caption">{caption}</span>
      </div>
    </div>
  )
}

function formatCompactDuration(milliseconds: number) {
  const totalMinutes = Math.floor(milliseconds / minuteMs)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes}m`
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

/** "7:02 – 7:27 PM", or "11:40 AM – 12:15 PM" across noon. */
function formatTimeRange(
  startIso: string,
  endIso: string | null,
  timezone: string,
) {
  const format = new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  })
  const start = format.format(new Date(startIso))
  if (!endIso) return start
  const end = format.format(new Date(endIso))
  const meridiem = / ([AP]M)$/u
  const startMeridiem = meridiem.exec(start)?.[1]
  return startMeridiem && startMeridiem === meridiem.exec(end)?.[1]
    ? `${start.replace(meridiem, "")} – ${end}`
    : `${start} – ${end}`
}

/** "8:21 PM" in the workspace's time zone. */
function formatTimeOfDay(epochMs: number, timezone: string) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(epochMs))
}

/** The short names the mode switch shows, and what each ring says. */
const modeNames = timerModeNames

type MutationResult = Awaited<ReturnType<typeof pauseTimerAction>>
type SuccessfulMutationResult = Extract<MutationResult, { ok: true }>

export function TimerRoute({
  initialDashboard,
}: Readonly<{ initialDashboard: TimerDashboardView }>) {
  const router = useRouter()
  const initialServerNow = Date.parse(initialDashboard.serverNow)
  const [now, setNow] = useState(initialServerNow)
  const [serverOffset, setServerOffset] = useState(0)
  const [subject, setSubject] = useState("")
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editingSubject, setEditingSubject] = useState("")
  const [sessionNotice, setSessionNotice] = useState<TimerSessionNotice | null>(
    null,
  )
  const [roomNotice, setRoomNotice] = useState<{
    key: number
    value: GroupStudyNoticeState
  } | null>(null)
  const dismissRoomNotice = useCallback(() => setRoomNotice(null), [])
  const showRoomNotice = useCallback((value: GroupStudyNoticeState) => {
    setRoomNotice((prev) => ({ key: (prev?.key ?? 0) + 1, value }))
  }, [])
  const [isPending, startTransition] = useTransition()
  const activeSession = initialDashboard.activeSession
  const sharedSession = initialDashboard.sharedSession
  const activeSessionId = activeSession?.id
  const activeElapsed = activeSession
    ? elapsedAt(activeSession, now, serverOffset)
    : 0
  const longestSessionMs = initialDashboard.history.reduce(
    (longest, session) =>
      session.mode === "short-break"
        ? longest
        : Math.max(longest, session.accumulatedMs),
    0,
  )
  const timerStatus = activeSession?.status ?? "ready"
  const hasRunningGroupTimer =
    sharedSession?.participants.some(
      (participant) => participant.status === "running",
    ) ?? false

  // What this device remembers (mode and lengths), read as the
  // page draws in the browser, so it opens in your mode instead of showing
  // Pomodoro and then switching. Only while hydrating a full page load is it
  // not known yet; those parts then fade in (data-ready below).
  const browser = useBrowserRender()
  const device = useMemo(
    () => (browser ? readDeviceTimerPrefs(activeSessionId) : null),
    [browser, activeSessionId],
  )
  // Choices made here win over what is stored, until the session changes.
  const [choices, setChoices] = useState<
    Readonly<{
      forSession: string | undefined
      mode?: TimerMode
      sessionMinutes?: number
    }>
  >({ forSession: activeSessionId })
  if (choices.forSession !== activeSessionId) {
    setChoices({ forSession: activeSessionId })
  }
  const setMode = (next: TimerMode) =>
    setChoices((current) => ({ ...current, mode: next }))
  const setSessionMinutes = (next: number) =>
    setChoices((current) => ({ ...current, sessionMinutes: next }))
  const mode: TimerMode =
    activeSession?.mode ?? choices.mode ?? device?.mode ?? "pomodoro"
  const sessionMinutes =
    activeSession?.durationMinutes ??
    choices.sessionMinutes ??
    device?.sessionMinutes ??
    null
  // Lengths chosen with − and + on this page, per mode.
  const [lengthByMode, setLengthByMode] = useState<
    Partial<Record<TimerMode, number>>
  >({})
  const [focusOpen, setFocusOpen] = useState(false)
  const chimePlayedRef = useRef(false)
  const notificationRevision = useRef(0)

  useEffect(() => {
    const clientNow = Date.now()
    const timeout = window.setTimeout(() => {
      setServerOffset(initialServerNow - clientNow)
      setNow(clientNow)
    }, 0)
    return () => window.clearTimeout(timeout)
  }, [initialServerNow])

  // Settings of sessions no longer running are dropped, so a leftover never
  // makes the loading screen think a timer is still going.
  useEffect(() => {
    pruneSessionSettings(activeSessionId)
  }, [activeSessionId])

  const activePreset = getPresetById(mode)
  const lengthMinutes = activeSession
    ? (sessionMinutes ?? activePreset.durationMinutes)
    : (lengthByMode[mode] ??
      device?.lengths[mode] ??
      activePreset.durationMinutes)
  const targetMs = lengthMinutes * minuteMs
  const isCountdown = targetMs > 0
  const limits = lengthLimits(mode)
  const breakMinutes =
    lengthByMode["short-break"] ?? device?.lengths["short-break"] ?? 5

  let displayMs = 0
  let isOvertime = false
  let progressPercent: number | null = null

  if (activeSession) {
    if (isCountdown) {
      const remainingMs = targetMs - activeElapsed
      if (remainingMs <= 0) {
        displayMs = Math.abs(remainingMs)
        isOvertime = true
        progressPercent = 100
      } else {
        displayMs = remainingMs
        isOvertime = false
        progressPercent = Math.min(100, (activeElapsed / targetMs) * 100)
      }
    } else {
      displayMs = activeElapsed
      isOvertime = false
      progressPercent = null
    }
  } else {
    displayMs = isCountdown ? targetMs : 0
  }

  useEffect(() => {
    if (!activeSession) {
      chimePlayedRef.current = false
      return
    }
    if (isCountdown && isOvertime && !chimePlayedRef.current) {
      chimePlayedRef.current = true
      playTimerChime()
      void cancelTimerNotification("timer-completion")
    }
  }, [activeSession, isCountdown, isOvertime])

  // Each second while something runs; otherwise often enough to keep the
  // "ends at" time true.
  const ticking = activeSession?.status === "running" || hasRunningGroupTimer
  useEffect(() => {
    const interval = window.setInterval(
      () => setNow(Date.now()),
      ticking ? 1_000 : 15_000,
    )
    return () => window.clearInterval(interval)
  }, [ticking])

  // Focus view keeps the screen awake while the timer runs.
  const focusShown = focusOpen && Boolean(activeSession)
  const focusRunning = focusShown && activeSession?.status === "running"
  useEffect(() => {
    if (!focusRunning || !("wakeLock" in navigator)) return
    let lock: WakeLockSentinel | null = null
    let released = false
    const acquire = () => {
      if (document.visibilityState !== "visible") return
      navigator.wakeLock
        .request("screen")
        .then((sentinel) => {
          if (released) void sentinel.release()
          else lock = sentinel
        })
        .catch(() => {
          // Not allowed here (battery saver, an old browser): carry on.
        })
    }
    acquire()
    document.addEventListener("visibilitychange", acquire)
    return () => {
      released = true
      document.removeEventListener("visibilitychange", acquire)
      void lock?.release()
    }
  }, [focusRunning])

  useEffect(() => {
    const day = getLocalDayWindow(
      initialDashboard.localDate,
      initialDashboard.timezone,
    )
    if (!day) return

    const delay = Math.max(
      250,
      day.end.getTime() - (Date.now() + serverOffset) + 100,
    )
    const timeout = window.setTimeout(() => router.refresh(), delay)
    return () => window.clearTimeout(timeout)
  }, [
    initialDashboard.localDate,
    initialDashboard.timezone,
    router,
    serverOffset,
  ])

  const dismissSessionNotice = useCallback(() => setSessionNotice(null), [])
  function handleResult(
    result: MutationResult,
  ): result is SuccessfulMutationResult {
    if (!result.ok) {
      toast.error(result.error.message, {
        duration: Infinity,
        closeButton: true,
      })
      return false
    }
    setNow(wallClockNow())
    router.refresh()
    return true
  }

  function changeLength(direction: -1 | 1) {
    if (activeSession || !isCountdown) return
    const next = Math.min(
      limits.max,
      Math.max(limits.min, lengthMinutes + direction * limits.step),
    )
    if (next === lengthMinutes) return
    triggerHaptic("selection")
    setLengthByMode((current) => ({ ...current, [mode]: next }))
    setPreferredLength(mode, next)
  }

  function handleSelectMode(newMode: TimerMode) {
    if (activeSession) return
    triggerHaptic("selection")
    setMode(newMode)
    setPreferredMode(newMode)
  }

  function cancelCompletionNotification() {
    notificationRevision.current += 1
    void cancelTimerNotification("timer-completion")
  }

  function scheduleCompletionNotification(
    session: SuccessfulMutationResult["data"],
    timerMode: TimerMode,
    minutes: number,
    permission?: Promise<boolean>,
  ) {
    if (!session.lastStartedAt || minutes === 0) return
    const targetTimestamp =
      Date.parse(session.lastStartedAt) +
      minutes * minuteMs -
      session.accumulatedMs
    const revision = ++notificationRevision.current
    void (permission ?? Promise.resolve(true)).then((granted) => {
      if (
        !granted ||
        revision !== notificationRevision.current ||
        targetTimestamp <= wallClockNow()
      )
        return
      void scheduleTimerNotification({
        targetTimestamp,
        title: `${modeNames[timerMode]} complete`,
        body:
          timerMode === "short-break"
            ? "Ready to get back to focusing?"
            : "Open Traketo to finish your session.",
        tag: "timer-completion",
      })
    })
  }

  function startNewTimer(overrideSubject?: string) {
    const chosenSubject = (overrideSubject ?? subject).trim()
    if (!chosenSubject) return

    triggerHaptic("heavy")
    const minutes = isCountdown ? lengthMinutes : 0
    const permission = minutes > 0 ? requestNotificationPermission() : undefined
    startTransition(async () => {
      const result = await startTimerAction({
        subject: chosenSubject,
        settings: { mode, durationMinutes: minutes },
      })
      if (!handleResult(result)) return
      trackRunningTimer(result.data.id)
      scheduleCompletionNotification(result.data, mode, minutes, permission)
      setSessionMode(result.data.id, mode)
      setSessionLength(result.data.id, minutes)
      setSessionMinutes(minutes)
      setSubject("")
      setSessionNotice({
        kind: "started",
        label: mode === "short-break" ? "Break started" : "Focus started",
      })
      chimePlayedRef.current = false
    })
  }

  function stopActiveTimer(suppressNotice: boolean) {
    if (!activeSession) return
    setFocusOpen(false)
    triggerHaptic("success")
    startTransition(async () => {
      const result = await stopTimerAction({
        expectedVersion: activeSession.version,
        sessionId: activeSession.id,
      })
      if (!handleResult(result)) return
      trackRunningTimer(null)
      cancelCompletionNotification()
      clearSessionMode(activeSession.id)
      chimePlayedRef.current = false
      if (!suppressNotice) {
        setSessionNotice({
          durationMs: result.data.accumulatedMs,
          kind: "saved",
        })
      }
    })
  }

  function finishTimer() {
    stopActiveTimer(false)
  }

  function handleRoomEnded() {
    trackRunningTimer(null)
    cancelCompletionNotification()
    if (activeSession) clearSessionMode(activeSession.id)
    chimePlayedRef.current = false
  }

  function handleTakeBreak() {
    if (!activeSession) return
    triggerHaptic("selection")
    startTransition(async () => {
      const stopResult = await stopTimerAction({
        expectedVersion: activeSession.version,
        sessionId: activeSession.id,
      })
      if (!stopResult.ok) {
        toast.error(stopResult.error.message, {
          duration: Infinity,
          closeButton: true,
        })
        return
      }
      trackRunningTimer(null)
      cancelCompletionNotification()
      clearSessionMode(activeSession.id)
      chimePlayedRef.current = false
      const startResult = await startTimerAction({
        subject: "Short break & stretch",
        settings: { mode: "short-break", durationMinutes: breakMinutes },
      })
      if (handleResult(startResult)) {
        setSessionNotice({
          kind: "break",
          durationMs: stopResult.data.accumulatedMs,
        })
        trackRunningTimer(startResult.data.id)
        setSessionMode(startResult.data.id, "short-break")
        setSessionLength(startResult.data.id, breakMinutes)
        setSessionMinutes(breakMinutes)
        scheduleCompletionNotification(
          startResult.data,
          "short-break",
          breakMinutes,
        )
      }
    })
  }

  function pauseTimer() {
    if (!activeSession) return
    triggerHaptic("selection")
    startTransition(async () => {
      const result = await pauseTimerAction({
        expectedVersion: activeSession.version,
        sessionId: activeSession.id,
      })
      if (!handleResult(result)) return
      trackRunningTimer(null)
      cancelCompletionNotification()
      setSessionNotice({ kind: "paused" })
    })
  }

  function resumeCurrentTimer() {
    if (!activeSession) return
    triggerHaptic("selection")
    startTransition(async () => {
      const result = await resumeTimerAction({
        expectedVersion: activeSession.version,
        sessionId: activeSession.id,
      })
      if (handleResult(result)) {
        setSessionNotice({ kind: "resumed" })
        trackRunningTimer(result.data.id)
        scheduleCompletionNotification(result.data, mode, lengthMinutes)
      }
    })
  }

  function saveSubject(session: TimerSessionView) {
    startTransition(async () => {
      const result = await editTimerSubjectAction({
        expectedVersion: session.version,
        sessionId: session.id,
        subject: editingSubject,
      })
      if (handleResult(result)) {
        setEditingId(null)
        setSessionNotice({ kind: "subject-updated" })
      }
    })
  }

  const ringState =
    activeSession?.status === "running"
      ? "running"
      : activeSession
        ? "paused"
        : "ready"
  // The stopwatch has no end, so its ring fills once an hour.
  const ringProgress = !activeSession
    ? 0
    : isCountdown
      ? (progressPercent ?? 0) / 100
      : (activeElapsed % (60 * minuteMs)) / (60 * minuteMs)
  const nowMs = now + serverOffset
  const endsAt = !isCountdown
    ? null
    : !activeSession
      ? nowMs + targetMs
      : activeSession.status === "running" && !isOvertime
        ? nowMs + (targetMs - activeElapsed)
        : null
  const ringCaption = !isCountdown
    ? activeSession
      ? "elapsed"
      : "Counts up"
    : isOvertime
      ? `past ${formatClock(targetMs)}`
      : endsAt !== null
        ? `Ends at ${formatTimeOfDay(endsAt, initialDashboard.timezone)}`
        : `of ${formatClock(targetMs)}`
  // Today's and recent subjects, newest first, for one tap.
  const pickUp = [
    ...initialDashboard.history.map((session) => session.subject),
    ...(initialDashboard.recentSubjects ?? []),
  ]
    .filter(
      (item, index, all) =>
        !timerPresets.some((preset) => preset.defaultSubject === item) &&
        all.findIndex((other) => other.toLowerCase() === item.toLowerCase()) ===
          index,
    )
    .slice(0, 4)
  const startLabel = timerStartLabel(mode)
  const primaryControl = !activeSession ? null : isOvertime &&
    mode !== "short-break" ? (
    <Button
      className="tp-btn tp-btn--primary"
      disabled={isPending}
      onClick={handleTakeBreak}
      type="button"
    >
      <Coffee aria-hidden="true" /> Take {breakMinutes}m break
    </Button>
  ) : activeSession.status === "running" ? (
    <Button
      className="tp-btn tp-btn--primary timer-control-primary"
      disabled={isPending}
      onClick={pauseTimer}
      type="button"
    >
      <Pause aria-hidden="true" /> Pause
    </Button>
  ) : (
    <Button
      className="tp-btn tp-btn--primary timer-control-primary"
      disabled={isPending}
      onClick={resumeCurrentTimer}
      type="button"
    >
      <Play aria-hidden="true" /> Resume
    </Button>
  )
  // In a study room your timer shrinks to one line above the room.
  const inRoom = Boolean(sharedSession && activeSession)
  const studyPanel = (
    <GroupStudyPanel
      hasActiveTimer={Boolean(activeSession)}
      nowMs={now + serverOffset}
      onLeave={inRoom ? () => stopActiveTimer(true) : undefined}
      onNotice={showRoomNotice}
      onRoomEnded={inRoom ? handleRoomEnded : undefined}
      pendingJoinRequest={initialDashboard.pendingJoinRequest}
      sharedHistory={initialDashboard.sharedHistory}
      sharedSession={sharedSession}
      suggestions={pickUp}
      timezone={initialDashboard.timezone}
      viewerName={initialDashboard.viewerName}
    />
  )
  const studyOnTop = Boolean(
    sharedSession ?? initialDashboard.pendingJoinRequest,
  )
  const ringLabel = isOvertime
    ? "Overtime"
    : activeSession && isCountdown
      ? "Remaining time"
      : activeSession
        ? "Elapsed time"
        : "Timer set to"

  return (
    <div className="tp" data-ready={browser}>
      {sessionNotice && !focusShown ? (
        <TimerSessionPill
          key={sessionNotice.kind}
          notice={sessionNotice}
          onDismiss={dismissSessionNotice}
        />
      ) : null}
      {roomNotice ? (
        <GroupStudyNotice
          key={roomNotice.key}
          notice={roomNotice.value}
          onDismiss={dismissRoomNotice}
        />
      ) : null}
      <span className="sr-only" role="status" aria-atomic="true">
        {activeSession
          ? ringState === "running"
            ? "Timer running"
            : "Timer paused"
          : ""}
      </span>
      <header className="tp-head">
        <div>
          <h1>Timer</h1>
          <p
            className="tp-head__today"
            data-empty={initialDashboard.totalCompletedMs < minuteMs}
          >
            {initialDashboard.totalCompletedMs < minuteMs
              ? "No focus yet today"
              : `${formatCompactDuration(initialDashboard.totalCompletedMs)} focused today`}
          </p>
        </div>
        <div className="tp-head__actions">
          {inRoom ? (
            <span className="tp-status tp-status--room">
              <Users aria-hidden="true" />
              {sharedSession?.isHost ? "Hosting" : "In a room"}
            </span>
          ) : activeSession ? (
            <span className="tp-status" data-state={timerStatus}>
              <span aria-hidden="true" />
              {timerStatus === "running"
                ? isOvertime
                  ? "Overtime"
                  : "Focusing"
                : "Paused"}
            </span>
          ) : null}
          {activeSession ? (
            <button
              aria-haspopup="dialog"
              aria-label="Focus view"
              className="tp-icon-btn tp-focus-open"
              onClick={() => setFocusOpen(true)}
              title="Focus view"
              type="button"
            >
              <Maximize2 aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </header>

      {inRoom && activeSession ? (
        <section aria-labelledby="focus-timer-heading" className="tp-mini">
          <h2 className="sr-only" id="focus-timer-heading">
            Your timer
          </h2>
          <svg aria-hidden="true" className="tp-mini__ring" viewBox="0 0 48 48">
            <circle className="tp-mini__track" cx="24" cy="24" r="20" />
            {ringProgress > 0 ? (
              <circle
                className="tp-mini__arc"
                cx="24"
                cy="24"
                data-overtime={isOvertime}
                data-state={ringState}
                pathLength={100}
                r="20"
                strokeDasharray={`${Math.min(100, ringProgress * 100)} 100`}
              />
            ) : null}
          </svg>
          <div className="tp-mini__text">
            <span
              aria-label={`${ringLabel} ${isOvertime ? "+" : ""}${formatClock(displayMs)}`}
              aria-live="off"
              className="tp-mini__time"
              role="timer"
            >
              {isOvertime ? "+" : ""}
              {formatClock(displayMs)}
            </span>
            <span className="tp-mini__caption" data-state={timerStatus}>
              {timerStatus === "running"
                ? isOvertime
                  ? "Overtime"
                  : "Focusing"
                : "Paused"}{" "}
              · {ringCaption}
            </span>
          </div>
          {activeSession.status === "running" ? (
            <button
              aria-label="Pause"
              className="tp-mini__btn timer-control-primary"
              disabled={isPending}
              onClick={pauseTimer}
              type="button"
            >
              <Pause aria-hidden="true" />
            </button>
          ) : (
            <button
              aria-label="Resume"
              className="tp-mini__btn timer-control-primary"
              disabled={isPending}
              onClick={resumeCurrentTimer}
              type="button"
            >
              <Play aria-hidden="true" />
            </button>
          )}
        </section>
      ) : (
        <section aria-labelledby="focus-timer-heading" className="tp-timer">
          <h2 className="sr-only" id="focus-timer-heading">
            {activeSession ? "Session in progress" : "Ready when you are"}
          </h2>
          <div
            aria-label="Timer mode"
            className="tp-modes glide-track"
            role="radiogroup"
          >
            {timerPresets.map((preset) => {
              const isSelected = mode === preset.id
              const isLocked = Boolean(activeSession) && !isSelected
              return (
                <button
                  aria-checked={isSelected}
                  className="tp-modes__item"
                  data-active={isSelected}
                  disabled={isPending || isLocked}
                  key={preset.id}
                  onClick={() => handleSelectMode(preset.id)}
                  role="radio"
                  title={isLocked ? "Mode is set for this session" : undefined}
                  type="button"
                >
                  {modeNames[preset.id]}
                </button>
              )
            })}
          </div>

          <div className="tp-dial">
            {!activeSession && isCountdown ? (
              <button
                aria-label={`${limits.step} ${limits.step === 1 ? "minute" : "minutes"} less`}
                className="tp-step"
                disabled={isPending || lengthMinutes <= limits.min}
                onClick={() => changeLength(-1)}
                type="button"
              >
                <Minus aria-hidden="true" />
              </button>
            ) : null}
            <TimerRing
              caption={ringCaption}
              isOvertime={isOvertime}
              label={ringLabel}
              milliseconds={displayMs}
              progress={ringProgress}
              state={ringState}
            />
            {!activeSession && isCountdown ? (
              <button
                aria-label={`${limits.step} ${limits.step === 1 ? "minute" : "minutes"} more`}
                className="tp-step"
                disabled={isPending || lengthMinutes >= limits.max}
                onClick={() => changeLength(1)}
                type="button"
              >
                <Plus aria-hidden="true" />
              </button>
            ) : null}
            {!activeSession && isCountdown ? (
              <span aria-live="polite" className="sr-only">
                {lengthMinutes} minutes
              </span>
            ) : null}
          </div>

          {activeSession ? (
            <div className="tp-active">
              <SubjectEditor
                editing={editingId === activeSession.id}
                editingSubject={editingSubject}
                isPending={isPending}
                onCancel={() => setEditingId(null)}
                onChange={setEditingSubject}
                onEdit={() => {
                  setEditingId(activeSession.id)
                  setEditingSubject(activeSession.subject)
                }}
                onSave={() => saveSubject(activeSession)}
                session={activeSession}
              />

              {isOvertime ? (
                <div className="tp-done" role="status">
                  <strong>Time&apos;s up. Nice focus.</strong>
                  <span>
                    {mode === "short-break"
                      ? "Break's over. Ready for the next block?"
                      : "Take a short break, or keep going."}
                  </span>
                </div>
              ) : null}

              <div className="tp-controls">
                {primaryControl}
                <Button
                  className="tp-btn tp-btn--secondary timer-control-secondary"
                  disabled={isPending}
                  onClick={finishTimer}
                  type="button"
                  variant="outline"
                >
                  <Square aria-hidden="true" />
                  {sharedSession ? "Stop & leave" : "Finish"}
                </Button>
              </div>
            </div>
          ) : (
            <form
              className="tp-start"
              onSubmit={(event) => {
                event.preventDefault()
                startNewTimer()
              }}
            >
              <div className="tp-start__field">
                <PencilLine aria-hidden="true" />
                <Input
                  aria-label="Session subject"
                  autoComplete="off"
                  className="tp-start__input"
                  disabled={isPending}
                  id="timer-subject"
                  maxLength={160}
                  onChange={(event) => setSubject(event.target.value)}
                  pattern={".*\\S.*"}
                  placeholder="What will you focus on?"
                  required
                  title="Enter what you’ll focus on."
                  value={subject}
                />
              </div>
              {pickUp.length > 0 ? (
                <div className="tp-recent">
                  <span id="tp-recent-label">Pick up again</span>
                  <div aria-labelledby="tp-recent-label" role="group">
                    {pickUp.map((item) => (
                      <button
                        aria-pressed={subject.trim() === item}
                        className="tp-chip"
                        disabled={isPending}
                        key={item}
                        onClick={() => {
                          setSubject(item)
                          triggerHaptic("selection")
                        }}
                        type="button"
                      >
                        {item}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
              <Button
                className="tp-btn tp-btn--primary timer-start-button"
                disabled={isPending}
                type="submit"
              >
                <Play aria-hidden="true" />
                {startLabel}
              </Button>
            </form>
          )}
          <p className="tp-note">Keeps counting if you switch tabs.</p>
        </section>
      )}

      {studyOnTop ? studyPanel : null}

      <section aria-labelledby="timer-overview-heading" className="tp-stats">
        <h2 className="sr-only" id="timer-overview-heading">
          Your focus today
        </h2>
        <div>
          <strong>
            {formatCompactDuration(initialDashboard.totalCompletedMs)}
          </strong>
          <span>Focused today</span>
        </div>
        <div>
          <strong>{initialDashboard.completedCount}</strong>
          <span>Sessions</span>
        </div>
        <div>
          <strong>{formatCompactDuration(longestSessionMs)}</strong>
          <span>Longest</span>
        </div>
      </section>

      <section aria-labelledby="timer-history-heading" className="tp-history">
        <div className="tp-section-head">
          <h2 id="timer-history-heading">Today&apos;s sessions</h2>
          {initialDashboard.history.length > 0 ? (
            <span>
              {initialDashboard.completedCount} ·{" "}
              {formatCompactDuration(initialDashboard.totalCompletedMs)}
            </span>
          ) : null}
        </div>

        {initialDashboard.history.length === 0 ? (
          <p className="tp-history__empty">
            Sessions appear here. See past days on Home.
          </p>
        ) : (
          <ul className="tp-history__list">
            {initialDashboard.history.map((session) => (
              <li className="tp-history__row" key={session.id}>
                <div>
                  <p>{session.subject}</p>
                  <span>
                    {formatTimeRange(
                      session.startedAt,
                      session.endedAt,
                      initialDashboard.timezone,
                    )}
                  </span>
                </div>
                <strong>{formatCompactDuration(session.accumulatedMs)}</strong>
                {!activeSession ? (
                  <button
                    aria-label={`Start again: ${session.subject}`}
                    className="tp-again"
                    disabled={isPending}
                    onClick={() => startNewTimer(session.subject)}
                    title="Start again"
                    type="button"
                  >
                    <RotateCcw aria-hidden="true" />
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog onOpenChange={setFocusOpen} open={focusShown}>
        {focusShown && activeSession ? (
          <DialogContent
            className="tp-focus"
            onOpenAutoFocus={(event) => {
              // Land on Pause (or Resume), the control that matters here.
              event.preventDefault()
              document
                .querySelector<HTMLButtonElement>(
                  ".tp-focus .tp-focus__primary",
                )
                ?.focus()
            }}
            onCloseAutoFocus={(event) => {
              // Back to the button that opened it.
              event.preventDefault()
              document
                .querySelector<HTMLButtonElement>(".tp-focus-open")
                ?.focus()
            }}
            overlayClassName="tp-focus__overlay"
            portalContainer={document.getElementById("app-device-viewport")}
          >
            <DialogTitle className="sr-only">Focus view</DialogTitle>
            {sessionNotice ? (
              <TimerSessionPill
                inFocusView
                key={sessionNotice.kind}
                notice={sessionNotice}
                onDismiss={dismissSessionNotice}
              />
            ) : null}
            <DialogDescription className="sr-only">
              Just the timer. The screen stays on while it runs.
            </DialogDescription>
            <button
              aria-label="Leave focus view"
              className="tp-icon-btn tp-focus__leave"
              onClick={() => setFocusOpen(false)}
              type="button"
            >
              <Minimize2 aria-hidden="true" />
            </button>
            <p className="tp-focus__mode">
              {modeNames[mode]}
              {endsAt !== null
                ? ` · ends ${formatTimeOfDay(endsAt, initialDashboard.timezone)}`
                : activeSession.status === "paused"
                  ? " · paused"
                  : ""}
            </p>
            <div className="tp-focus__ring">
              <TimerRing
                caption={isOvertime ? ringCaption : ""}
                isOvertime={isOvertime}
                label={ringLabel}
                milliseconds={displayMs}
                progress={ringProgress}
                state={ringState}
              />
            </div>
            <p className="tp-focus__subject">{activeSession.subject}</p>
            <div className="tp-focus__controls">
              <button
                aria-label={sharedSession ? "Stop & leave" : "Finish"}
                className="tp-round tp-round--secondary"
                disabled={isPending}
                onClick={finishTimer}
                type="button"
              >
                <Square aria-hidden="true" />
              </button>
              {isOvertime && mode !== "short-break" ? (
                <button
                  aria-label={`Take ${breakMinutes}m break`}
                  className="tp-round tp-round--primary tp-focus__primary"
                  disabled={isPending}
                  onClick={handleTakeBreak}
                  type="button"
                >
                  <Coffee aria-hidden="true" />
                </button>
              ) : activeSession.status === "running" ? (
                <button
                  aria-label="Pause"
                  className="tp-round tp-round--primary tp-focus__primary"
                  disabled={isPending}
                  onClick={pauseTimer}
                  type="button"
                >
                  <Pause aria-hidden="true" />
                </button>
              ) : (
                <button
                  aria-label="Resume"
                  className="tp-round tp-round--primary tp-focus__primary"
                  disabled={isPending}
                  onClick={resumeCurrentTimer}
                  type="button"
                >
                  <Play aria-hidden="true" />
                </button>
              )}
              <span aria-hidden="true" className="tp-round tp-round--spacer" />
            </div>
            <p className="tp-focus__hint">
              {activeSession.status === "running"
                ? "The screen stays on while this is open."
                : "Paused. Resume when you're ready."}
            </p>
          </DialogContent>
        ) : null}
      </Dialog>

      {studyOnTop ? null : studyPanel}
    </div>
  )
}

function SubjectEditor({
  editing,
  editingSubject,
  isPending,
  onCancel,
  onChange,
  onEdit,
  onSave,
  session,
}: Readonly<{
  editing: boolean
  editingSubject: string
  isPending: boolean
  onCancel: () => void
  onChange: (value: string) => void
  onEdit: () => void
  onSave: () => void
  session: TimerSessionView
}>) {
  if (editing) {
    return (
      <form
        className="tp-subject tp-subject--editing"
        onSubmit={(event) => {
          event.preventDefault()
          onSave()
        }}
      >
        <label className="sr-only" htmlFor={`subject-${session.id}`}>
          Edit session subject
        </label>
        <Input
          autoFocus
          disabled={isPending}
          id={`subject-${session.id}`}
          maxLength={160}
          onChange={(event) => onChange(event.target.value)}
          required
          value={editingSubject}
        />
        <Button
          aria-label="Save subject"
          disabled={isPending}
          size="icon-lg"
          type="submit"
        >
          <Check aria-hidden="true" />
        </Button>
        <Button
          aria-label="Cancel subject edit"
          disabled={isPending}
          onClick={onCancel}
          size="icon-lg"
          type="button"
          variant="ghost"
        >
          <X aria-hidden="true" />
        </Button>
      </form>
    )
  }

  return (
    <div className="tp-subject">
      <p>{session.subject}</p>
      <button
        aria-label={`Edit subject ${session.subject}`}
        disabled={isPending}
        onClick={onEdit}
        type="button"
      >
        <Pencil aria-hidden="true" />
      </button>
    </div>
  )
}
