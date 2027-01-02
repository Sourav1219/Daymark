"use client"

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  useTransition,
  type ReactNode,
} from "react"
import {
  Ban,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardPaste,
  Copy,
  Eye,
  EyeOff,
  LogOut,
  Minus,
  MoreHorizontal,
  Play,
  Plus,
  Power,
  RefreshCw,
  Share,
  SlidersHorizontal,
  UserMinus,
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
import {
  cancelJoinRequestAction,
  createGroupStudyAction,
  endGroupStudySessionAction,
  joinGroupStudyAction,
  moderateGroupStudyParticipantAction,
  regenerateGroupStudyJoinCodeAction,
  respondToJoinRequestAction,
  setGroupStudyJoinLockedAction,
  updateGroupStudySettingsAction,
} from "@/features/timer/application/actions"
import { calculateTimerElapsedMs } from "@/features/timer/domain/timer"
import { groupStudySnapshotChanged } from "@/features/timer/domain/group-study-sync"
import type {
  GroupStudyActivityView,
  GroupStudyHistoryView,
  GroupStudyJoinRequestView,
  GroupStudyParticipantView,
  GroupStudySessionView,
} from "@/features/timer/domain/types"
import {
  GroupStudyNotice,
  type GroupStudyNoticeState,
} from "@/features/timer/components/group-study-notice"
import { trackRunningTimer } from "./timer-lifecycle-boundary"
import { useSheetDismiss } from "@/features/quests/components/use-sheet-dismiss"

function initials(name: string) {
  return name
    .split(/\s+/u)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? "")
    .join("")
}

function activityCopy(activity: GroupStudyActivityView) {
  switch (activity.action) {
    case "joined":
      return "joined and started focusing"
    case "paused":
      return "paused their timer"
    case "resumed":
      return "resumed their timer"
    case "left":
      return "stopped and left the room"
    case "removed":
      return "was removed by the host"
    case "blocked":
      return "was blocked and removed by the host"
  }
}

function formatCompactDuration(durationMs: number) {
  const totalMinutes = Math.floor(durationMs / 60_000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours === 0) return `${minutes}m`
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`
}

const privacyModeStorageKey = "traketo:group-study-privacy-mode"
const privacyModeChangedEvent = "traketo:group-study-privacy-mode-change"

let inMemoryPrivacyMode: boolean | null = null

function subscribeToPrivacyMode(onChange: () => void) {
  window.addEventListener(privacyModeChangedEvent, onChange)
  window.addEventListener("storage", onChange)
  return () => {
    window.removeEventListener(privacyModeChangedEvent, onChange)
    window.removeEventListener("storage", onChange)
  }
}

function getClientPrivacyMode(): boolean {
  if (inMemoryPrivacyMode !== null) return inMemoryPrivacyMode
  try {
    return window.localStorage.getItem(privacyModeStorageKey) === "true"
  } catch {
    return false
  }
}

function setClientPrivacyMode(value: boolean): void {
  inMemoryPrivacyMode = value
  try {
    window.localStorage.setItem(privacyModeStorageKey, String(value))
  } catch {
    // Ignore localStorage access errors
  }
  try {
    window.dispatchEvent(new Event(privacyModeChangedEvent))
  } catch {
    // Ignore dispatch errors
  }
}

function getServerPrivacyMode(): boolean {
  return false
}

export function GroupStudyPanel({
  hasActiveTimer,
  nowMs,
  onLeave,
  onNotice,
  onRoomEnded,
  pendingJoinRequest,
  sharedHistory,
  sharedSession,
  suggestions = [],
  timezone,
  viewerName,
}: Readonly<{
  hasActiveTimer: boolean
  nowMs: number
  /** Stops your timer, which takes you out of the room. */
  onLeave?: (() => void) | undefined
  /** Lifts room pills above layout shifts when entering or leaving a room. */
  onNotice?: ((notice: GroupStudyNoticeState) => void) | undefined
  /** Clears local timer tracking when the host ends the room for everyone. */
  onRoomEnded?: (() => void) | undefined
  pendingJoinRequest: GroupStudyJoinRequestView | null
  sharedHistory: readonly GroupStudyHistoryView[]
  sharedSession: GroupStudySessionView | null
  /** Recent subjects, offered as one-tap choices. */
  suggestions?: readonly string[] | undefined
  timezone: string
  /** Suggests "Asha's room" as the room name. */
  viewerName?: string | null | undefined
}>) {
  const router = useRouter()
  const firstName = viewerName?.trim().split(/\s+/u)[0]
  const defaultRoomName = firstName ? `${firstName}'s room` : ""
  const [roomName, setRoomName] = useState(defaultRoomName)
  const [subject, setSubject] = useState("")
  const [participantLimit, setParticipantLimit] = useState(8)
  const [joinCode, setJoinCode] = useState("")
  const [copied, setCopied] = useState(false)
  const privacyMode = useSyncExternalStore(
    subscribeToPrivacyMode,
    getClientPrivacyMode,
    getServerPrivacyMode,
  )
  const [localNotice, setLocalNotice] = useState<{
    key: number
    value: GroupStudyNoticeState
  } | null>(null)
  const dismissNotice = useCallback(() => setLocalNotice(null), [])
  const showNotice = useCallback(
    (value: GroupStudyNoticeState) => {
      if (onNotice) {
        onNotice(value)
      } else {
        setLocalNotice((prev) => ({ key: (prev?.key ?? 0) + 1, value }))
      }
    },
    [onNotice],
  )
  const [isPending, startTransition] = useTransition()
  // Start and Join open in a sheet; an invite link (?join=CODE) opens Join
  // with the code filled in.
  const [sheet, setSheet] = useState<"join" | "start" | null>(null)
  const [canPaste, setCanPaste] = useState(false)

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setCanPaste(typeof navigator.clipboard?.readText === "function")
      const url = new URL(window.location.href)
      const invited = cleanCode(url.searchParams.get("join") ?? "")
      if (!invited) return
      url.searchParams.delete("join")
      window.history.replaceState(window.history.state, "", url)
      if (sharedSession) return
      setJoinCode(invited)
      setSheet("join")
    }, 0)
    return () => window.clearTimeout(timeout)
    // Read once, when the page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  async function pasteCode() {
    try {
      const code = cleanCode(await navigator.clipboard.readText())
      if (code.length === codeLength) {
        setJoinCode(code)
        return
      }
      toast.info("No room code on your clipboard. Type it in instead.")
    } catch {
      toast.info("Paste isn't allowed here. Type the code in instead.")
    }
    document.getElementById("group-study-code")?.focus()
  }

  function togglePrivacyMode() {
    const next = !getClientPrivacyMode()
    setClientPrivacyMode(next)
    showNotice({ kind: next ? "privacy-on" : "privacy-off" })
  }

  // Prefer the realtime stream and start bounded polling only when that stream
  // cannot connect. Running both at once duplicated auth, rate-limit, and
  // database work every 5–15 seconds for every participant.
  useEffect(() => {
    if (!sharedSession) return
    let lastActivityCount = sharedSession.activities.length
    let lastJoinRequestCount = sharedSession.joinRequests.length
    let lastVersion = sharedSession.version
    let lastParticipantCount = sharedSession.participants.length
    let stableCount = 0
    let pollingFallback = false
    let stopped = false
    let timeout: number | undefined
    let connectionTimeout: number | undefined
    let reconnectTimeout: number | undefined
    let events: EventSource | undefined

    const poll = async () => {
      try {
        const response = await fetch(
          `/api/timer/group-poll?roomId=${sharedSession.id}`,
          { credentials: "same-origin" },
        )
        if (stopped) return
        if (response.status === 204 || response.status === 404) {
          stopped = true
          router.refresh()
          return
        }
        if (!response.ok) return
        const data = (await response.json()) as {
          activityCount: number
          joinRequestCount: number
          participantCount: number
          version: number
          status: string
        }
        if (data.status !== "active") {
          // Room closed — force refresh to show the closed state.
          router.refresh()
          return
        }
        if (
          groupStudySnapshotChanged(
            {
              activityCount: lastActivityCount,
              joinRequestCount: lastJoinRequestCount,
              participantCount: lastParticipantCount,
              version: lastVersion,
            },
            data,
          )
        ) {
          lastActivityCount = data.activityCount
          lastJoinRequestCount = data.joinRequestCount
          lastVersion = data.version
          lastParticipantCount = data.participantCount
          stableCount = 0
          router.refresh()
        } else {
          stableCount++
        }
      } catch {
        // Network error — silently skip this poll.
      }
    }

    // Start responsively, then back off once the room is stable.
    // Other participants can pause or resume without changing the room version.
    const getInterval = () =>
      lastParticipantCount > 1 || stableCount < 2 ? 5_000 : 30_000
    const schedule = () => {
      if (stopped || !pollingFallback) return
      if (timeout) window.clearTimeout(timeout)
      timeout = window.setTimeout(
        async () => {
          await poll()
          schedule()
        },
        document.visibilityState === "visible" ? getInterval() : 30_000,
      )
    }
    const connectEvents = () => {
      if (stopped) return
      const nextEvents = new EventSource(
        `/api/timer/group-events?roomId=${encodeURIComponent(sharedSession.id)}`,
      )
      events = nextEvents
      nextEvents.onopen = () => {
        if (connectionTimeout) window.clearTimeout(connectionTimeout)
        pollingFallback = false
        if (timeout) window.clearTimeout(timeout)
      }
      nextEvents.addEventListener("room-changed", () => {
        stableCount = 0
        router.refresh()
      })
      nextEvents.onerror = () => {
        if (connectionTimeout) window.clearTimeout(connectionTimeout)
        // Replace EventSource's one-second reconnect loop with a bounded retry.
        // A 204 response means realtime is intentionally unavailable and is
        // terminal; transient/network closures are retried after one minute.
        const shouldReconnect = nextEvents.readyState !== EventSource.CLOSED
        nextEvents.close()
        if (!pollingFallback && !stopped) {
          pollingFallback = true
          void poll().finally(schedule)
        }
        if (shouldReconnect && !stopped) {
          reconnectTimeout = window.setTimeout(connectEvents, 60_000)
        }
      }
      connectionTimeout = window.setTimeout(() => {
        if (nextEvents.readyState === EventSource.OPEN || stopped) return
        nextEvents.close()
        if (!pollingFallback) {
          pollingFallback = true
          void poll().finally(schedule)
        }
        reconnectTimeout = window.setTimeout(connectEvents, 60_000)
      }, 3_000)
    }
    connectEvents()
    const handleVisibilityChange = () => {
      if (timeout) window.clearTimeout(timeout)
      if (document.visibilityState === "visible" && pollingFallback) {
        stableCount = 0
        void poll().finally(schedule)
      } else {
        schedule()
      }
    }
    document.addEventListener("visibilitychange", handleVisibilityChange)
    return () => {
      stopped = true
      events?.close()
      if (timeout) window.clearTimeout(timeout)
      if (connectionTimeout) window.clearTimeout(connectionTimeout)
      if (reconnectTimeout) window.clearTimeout(reconnectTimeout)
      document.removeEventListener("visibilitychange", handleVisibilityChange)
    }
  }, [router, sharedSession])

  // Heartbeat: ping /api/timer/heartbeat every 60 s while in an active room
  // so the server knows this tab is still alive.
  useEffect(() => {
    if (!sharedSession) return
    const sendHeartbeat = () =>
      fetch("/api/timer/heartbeat", {
        credentials: "same-origin",
        method: "POST",
      }).catch(() => undefined)

    // Send immediately on mount, then every 60 s.
    void sendHeartbeat()
    const interval = window.setInterval(sendHeartbeat, 60_000)
    return () => window.clearInterval(interval)
  }, [sharedSession])

  function createRoom() {
    const submittedRoomName = roomName.trim()
    startTransition(async () => {
      const result = await createGroupStudyAction({
        name: roomName,
        participantLimit,
        subject,
      })
      if (!result.ok) {
        toast.error(result.error.message)
        return
      }
      trackRunningTimer(result.data.timerSessionId)
      setRoomName(defaultRoomName)
      setSubject("")
      setSheet(null)
      showNotice({
        joinCode: result.data.joinCode,
        kind: "created",
        roomName: submittedRoomName || undefined,
      })
      router.refresh()
    })
  }

  function joinRoom() {
    startTransition(async () => {
      const result = await joinGroupStudyAction({ joinCode })
      if (!result.ok) {
        toast.error(result.error.message)
        return
      }
      setJoinCode("")
      setSheet(null)
      // When the room is locked, the response is a pending request (no subject).
      if (result.data.status !== "joined") {
        toast.info("Your request to join has been sent to the host.")
        router.refresh()
        return
      }
      trackRunningTimer(result.data.timerSessionId)
      router.refresh()
    })
  }

  async function copyCode() {
    if (!sharedSession) return
    await navigator.clipboard.writeText(sharedSession.joinCode)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1_600)
  }

  /** The invite link: opening it brings up Join with the code filled in. */
  function inviteLink(code: string) {
    return `${window.location.origin}/timer?join=${encodeURIComponent(code)}`
  }

  async function shareInvite() {
    if (!sharedSession) return
    const url = inviteLink(sharedSession.joinCode)
    const text = `Study with me in “${sharedSession.name}”. Code ${sharedSession.joinCode}`
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ text, title: sharedSession.name, url })
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") return
      }
    }
    await navigator.clipboard.writeText(url)
    toast.success("Invite link copied")
  }

  const roomsToday =
    sharedHistory.length > 0 ? (
      <RoomsToday
        history={sharedHistory}
        privacyMode={privacyMode}
        timezone={timezone}
      />
    ) : null
  const roomNotice =
    !onNotice && localNotice ? (
      <GroupStudyNotice
        key={localNotice.key}
        notice={localNotice.value}
        onDismiss={dismissNotice}
      />
    ) : null

  if (sharedSession) {
    return (
      <section aria-labelledby="group-study-heading" className="gs">
        <h2 className="gs-title" id="group-study-heading">
          Study together
        </h2>
        <ActiveRoom
          copied={copied}
          key={`${sharedSession.id}:${sharedSession.version}`}
          nowMs={nowMs}
          onCopy={copyCode}
          onShare={shareInvite}
          onTogglePrivacyMode={togglePrivacyMode}
          privacyMode={privacyMode}
          session={sharedSession}
          timezone={timezone}
        />
        {onLeave || sharedSession.isHost ? (
          <LeaveRoom
            nowMs={nowMs}
            onEnded={(participantCount, elapsedMs) => {
              onRoomEnded?.()
              showNotice({
                kind: "ended",
                participantCount,
                savedLabel:
                  elapsedMs > 0 ? formatCompactDuration(elapsedMs) : null,
              })
            }}
            onLeave={
              onLeave
                ? (savedLabel) => {
                    showNotice({ kind: "left", savedLabel })
                    onLeave()
                  }
                : undefined
            }
            session={sharedSession}
          />
        ) : null}
        {roomsToday}
        {roomNotice}
      </section>
    )
  }

  if (pendingJoinRequest) {
    return (
      <section aria-labelledby="group-study-heading" className="gs">
        <h2 className="gs-title" id="group-study-heading">
          Study together
        </h2>
        <WaitingForHost request={pendingJoinRequest} />
        {roomsToday}
        {roomNotice}
      </section>
    )
  }

  return (
    <section aria-label="Study together" className="gs">
      <button
        aria-haspopup="dialog"
        className="gs-entry"
        onClick={() => setSheet("start")}
        type="button"
      >
        <span aria-hidden="true" className="gs-entry__icon">
          <Users />
        </span>
        <span className="gs-entry__text">
          <strong>Study together</strong>
          <span>Focus alongside friends, each on your own timer</span>
        </span>
        <ChevronRight aria-hidden="true" className="gs-entry__chevron" />
      </button>
      {roomsToday}
      {roomNotice}
      <GsSheet
        description="Start a room, or join one with its code."
        initialFocus={
          sheet === "join"
            ? "#group-study-code"
            : roomName
              ? "#group-study-subject"
              : "#group-study-name"
        }
        onClose={() => setSheet(null)}
        open={sheet !== null}
        title="Study together"
      >
        <div aria-label="Start or join" className="gs-tabs" role="tablist">
          <button
            aria-controls="gs-start-panel"
            aria-selected={sheet !== "join"}
            id="gs-start-tab"
            onClick={() => setSheet("start")}
            role="tab"
            type="button"
          >
            Start a room
          </button>
          <button
            aria-controls="gs-join-panel"
            aria-selected={sheet === "join"}
            id="gs-join-tab"
            onClick={() => setSheet("join")}
            role="tab"
            type="button"
          >
            Join with a code
          </button>
        </div>

        {sheet === "join" ? (
          <form
            aria-labelledby="gs-join-tab"
            className="gs-form"
            id="gs-join-panel"
            onSubmit={(event) => {
              event.preventDefault()
              joinRoom()
            }}
            role="tabpanel"
          >
            {canPaste ? (
              <button
                className="gs-paste"
                disabled={hasActiveTimer || isPending}
                onClick={() => void pasteCode()}
                type="button"
              >
                <ClipboardPaste aria-hidden="true" />
                <span>
                  <strong>Paste a code</strong>
                  <span>From a message a friend sent you</span>
                </span>
              </button>
            ) : null}
            <label className="gs-label" htmlFor="group-study-code">
              Room code
            </label>
            <div className="gs-code">
              <input
                autoCapitalize="characters"
                autoComplete="off"
                className="gs-code__input"
                disabled={hasActiveTimer || isPending}
                id="group-study-code"
                maxLength={codeLength}
                onChange={(event) => setJoinCode(cleanCode(event.target.value))}
                spellCheck={false}
                value={joinCode}
              />
              <span aria-hidden="true" className="gs-code__boxes">
                {Array.from({ length: codeLength }, (_, index) => (
                  <span
                    data-active={index === Math.min(joinCode.length, 7)}
                    key={index}
                  >
                    {joinCode[index] ?? ""}
                  </span>
                ))}
              </span>
            </div>
            <p className="gs-hint">
              {hasActiveTimer
                ? "Finish your current timer first, then join a room."
                : "Letters and numbers from the host. Locked rooms ask the host first."}
            </p>
            <Button
              className="gs-btn gs-btn--primary"
              disabled={
                hasActiveTimer || isPending || joinCode.length < codeLength
              }
              type="submit"
            >
              Join room
            </Button>
          </form>
        ) : (
          <form
            aria-labelledby="gs-start-tab"
            className="gs-form"
            id="gs-start-panel"
            onSubmit={(event) => {
              event.preventDefault()
              createRoom()
            }}
            role="tabpanel"
          >
            <label className="gs-label" htmlFor="group-study-name">
              Room name
            </label>
            <Input
              autoComplete="off"
              className="gs-input"
              disabled={hasActiveTimer || isPending}
              id="group-study-name"
              maxLength={80}
              onChange={(event) => setRoomName(event.target.value)}
              placeholder="e.g. Finals focus room"
              required
              value={roomName}
            />
            <label className="gs-label" htmlFor="group-study-subject">
              What you&apos;ll study
            </label>
            <Input
              autoComplete="off"
              className="gs-input"
              disabled={hasActiveTimer || isPending}
              id="group-study-subject"
              maxLength={160}
              onChange={(event) => setSubject(event.target.value)}
              placeholder="e.g. Physics revision"
              required
              value={subject}
            />
            {suggestions.length > 0 ? (
              <div
                aria-label="Recent subjects"
                className="gs-chips"
                role="group"
              >
                {suggestions.slice(0, 4).map((item) => (
                  <button
                    aria-pressed={subject.trim() === item}
                    disabled={hasActiveTimer || isPending}
                    key={item}
                    onClick={() => setSubject(item)}
                    type="button"
                  >
                    {item}
                  </button>
                ))}
              </div>
            ) : null}
            <Stepper
              disabled={hasActiveTimer || isPending}
              label="People, you included"
              max={20}
              min={2}
              onChange={setParticipantLimit}
              value={participantLimit}
            />
            <p className="gs-hint">
              {hasActiveTimer
                ? "Finish your current timer first, then start a room."
                : "Your timer starts with the room. Everyone keeps their own timer; the room shows who's focusing."}
            </p>
            <Button
              className="gs-btn gs-btn--primary"
              disabled={hasActiveTimer || isPending}
              type="submit"
            >
              <Play aria-hidden="true" /> Start room
            </Button>
          </form>
        )}
      </GsSheet>
    </section>
  )
}

const codeLength = 8

/** Room codes use letters and digits that can't be mistaken for others. */
function cleanCode(value: string) {
  return value
    .toUpperCase()
    .replace(/[^23456789A-HJ-NP-Z]/gu, "")
    .slice(0, codeLength)
}

/** "15:46", or "1:02:03" past an hour. */
function formatClock(milliseconds: number) {
  const total = Math.floor(Math.max(0, milliseconds) / 1_000)
  const hours = Math.floor(total / 3_600)
  const minutes = String(Math.floor((total % 3_600) / 60)).padStart(2, "0")
  const seconds = String(total % 60).padStart(2, "0")
  return hours > 0 ? `${hours}:${minutes}:${seconds}` : `${minutes}:${seconds}`
}

function participantElapsed(
  participant: GroupStudyParticipantView,
  nowMs: number,
) {
  return calculateTimerElapsedMs({
    accumulatedMs: participant.accumulatedMs,
    lastStartedAt: participant.lastStartedAt,
    nowMs,
    status: participant.status,
  })
}

/** "7:02 PM" in the workspace's time zone. */
function formatTimeOfDay(isoDate: string, timezone: string) {
  return new Intl.DateTimeFormat("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: timezone,
  }).format(new Date(isoDate))
}

/** "just now", "2 min ago", "1 hr ago". */
function ago(isoDate: string, nowMs: number) {
  const minutes = Math.floor((nowMs - Date.parse(isoDate)) / 60_000)
  if (minutes < 1) return "just now"
  if (minutes < 60) return `${minutes} min ago`
  return `${Math.floor(minutes / 60)} hr ago`
}

const avatarTones = 5
/** A steady colour per person, from their id. */
function toneOf(key: string) {
  let hash = 0
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) | 0
  return Math.abs(hash) % avatarTones
}

function Avatar({
  id,
  name,
  small = false,
}: Readonly<{ id: string; name: string; small?: boolean }>) {
  const letters = initials(name)
  return (
    <span
      aria-hidden="true"
      className="gs-avatar"
      data-small={small}
      data-tone={toneOf(id)}
    >
      {small ? letters.slice(0, 1) : letters}
    </span>
  )
}

function Stepper({
  disabled,
  label,
  max,
  min,
  onChange,
  value,
}: Readonly<{
  disabled: boolean
  label: string
  max: number
  min: number
  onChange: (value: number) => void
  value: number
}>) {
  return (
    <div className="gs-stepper" role="group" aria-label={label}>
      <span className="gs-stepper__label">{label}</span>
      <button
        aria-label={`Fewer ${label.toLowerCase().startsWith("people") ? "people" : ""}`.trim()}
        disabled={disabled || value <= min}
        onClick={() => onChange(Math.max(min, value - 1))}
        type="button"
      >
        <Minus aria-hidden="true" />
      </button>
      <output aria-live="polite">{value}</output>
      <button
        aria-label={`More ${label.toLowerCase().startsWith("people") ? "people" : ""}`.trim()}
        disabled={disabled || value >= max}
        onClick={() => onChange(Math.min(max, value + 1))}
        type="button"
      >
        <Plus aria-hidden="true" />
      </button>
    </div>
  )
}

/**
 * A bottom sheet sized to its content, like New task: it closes by pulling
 * down, tapping outside, the back button or ✕, and rises above the
 * on-screen keyboard so the button under the last field stays in view.
 */
function GsSheet({
  children,
  description,
  initialFocus,
  onClose,
  open,
  title,
}: Readonly<{
  children: ReactNode
  description: string
  /** Where the cursor goes on opening; the ✕ otherwise. */
  initialFocus?: string | undefined
  onClose: () => void
  open: boolean
  title: string
}>) {
  const sheetRef = useRef<HTMLDivElement>(null)
  const { sheetProps, leaveThen } = useSheetDismiss({
    disabled: false,
    dragFrom: ".gs-sheet__grip, .gs-sheet__head",
    onClose,
    open,
  })

  // Keep clear of the on-screen keyboard.
  useEffect(() => {
    const viewport = window.visualViewport
    const sheet = sheetRef.current
    if (!viewport || !sheet) return
    const update = () => {
      const covered = Math.max(
        0,
        window.innerHeight - viewport.height - viewport.offsetTop,
      )
      sheet.style.setProperty("--gs-keyboard", `${Math.round(covered)}px`)
    }
    update()
    viewport.addEventListener("resize", update)
    viewport.addEventListener("scroll", update)
    return () => {
      viewport.removeEventListener("resize", update)
      viewport.removeEventListener("scroll", update)
    }
  }, [open])

  // Finish unwinding the sheet history before exposing the tab bar.
  const closeSheet = () => leaveThen(onClose)
  if (!open) return null
  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) closeSheet()
      }}
    >
      <DialogContent
        className="gs-sheet"
        onOpenAutoFocus={(event) => {
          const target = initialFocus
            ? sheetRef.current?.querySelector<HTMLElement>(initialFocus)
            : null
          if (target && !target.hasAttribute("disabled")) {
            event.preventDefault()
            target.focus()
          }
        }}
        overlayClassName="gs-sheet__overlay"
        portalContainer={document.getElementById("app-device-viewport")}
        ref={sheetRef}
        {...sheetProps}
      >
        <div aria-hidden="true" className="gs-sheet__grip" />
        <div className="gs-sheet__head">
          <DialogTitle className="gs-sheet__title">{title}</DialogTitle>
          <button
            aria-label="Close"
            className="gs-sheet__close"
            onClick={closeSheet}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        </div>
        <DialogDescription className="sr-only">{description}</DialogDescription>
        <div className="gs-sheet__body">{children}</div>
      </DialogContent>
    </Dialog>
  )
}

/** Waiting for a locked room's host; it checks by itself. */
function WaitingForHost({
  request,
}: Readonly<{ request: GroupStudyJoinRequestView }>) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    const check = window.setInterval(() => {
      if (document.visibilityState === "visible") router.refresh()
    }, 8_000)
    return () => window.clearInterval(check)
  }, [router])

  function cancel() {
    startTransition(async () => {
      const result = await cancelJoinRequestAction({ requestId: request.id })
      if (!result.ok) {
        toast.error(result.error.message)
        router.refresh()
        return
      }
      toast.success("Request withdrawn")
      router.refresh()
    })
  }

  return (
    <div className="gs-card gs-waiting" role="status">
      <span aria-hidden="true" className="gs-waiting__dots">
        <span />
        <span />
        <span />
      </span>
      <strong>Waiting for the host</strong>
      <p>
        You asked to join{" "}
        {request.roomName ? <b>{request.roomName}</b> : "a room"}. This updates
        by itself when you&apos;re let in.
      </p>
      <Button
        className="gs-btn gs-btn--secondary"
        disabled={isPending}
        onClick={cancel}
        type="button"
        variant="outline"
      >
        Cancel request
      </Button>
    </div>
  )
}

function ActiveRoom({
  copied,
  nowMs,
  onCopy,
  onShare,
  onTogglePrivacyMode,
  privacyMode,
  session,
  timezone,
}: Readonly<{
  copied: boolean
  nowMs: number
  onCopy: () => void
  onShare: () => void
  onTogglePrivacyMode: () => void
  privacyMode: boolean
  session: GroupStudySessionView
  timezone: string
}>) {
  const router = useRouter()
  const [isPending, startTransition] = useTransition()
  const [manageOpen, setManageOpen] = useState(false)
  const [personId, setPersonId] = useState<string | null>(null)
  const person = session.participants.find((p) => p.id === personId) ?? null
  const alone =
    session.participants.length === 1 && session.joinRequests.length === 0
  const latest = session.activities[0]

  function run(
    task: () => Promise<{ ok: boolean; error?: { message: string } }>,
  ) {
    startTransition(async () => {
      const result = await task()
      if (!result.ok) {
        toast.error(result.error?.message ?? "That didn't work. Try again.")
        return
      }
      router.refresh()
    })
  }

  const privacyLabel = privacyMode
    ? "Disable privacy mode: reveal subjects"
    : "Enable privacy mode: mask subjects as Focusing"

  return (
    <div className="gs-card gs-room">
      <div className="gs-room__head">
        <div className="gs-room__titles">
          <span className="gs-live">
            <span aria-hidden="true" />
            Live ·{" "}
            {alone
              ? "just you"
              : `${session.participants.length} of ${session.participantLimit}`}
          </span>
          <h3>{session.name}</h3>
          <p className={privacyMode ? "group-study-room__subject--masked" : ""}>
            {privacyMode ? "Focusing" : session.subject}
          </p>
        </div>
        <div className="gs-room__tools">
          <button
            aria-label={privacyLabel}
            aria-pressed={privacyMode}
            className="gs-icon-btn"
            onClick={onTogglePrivacyMode}
            title={privacyMode ? "Subjects hidden" : "Hide subjects"}
            type="button"
          >
            {privacyMode ? (
              <EyeOff aria-hidden="true" />
            ) : (
              <Eye aria-hidden="true" />
            )}
          </button>
          {session.isHost ? (
            <button
              aria-haspopup="dialog"
              aria-label="Manage room"
              className="gs-icon-btn"
              onClick={() => setManageOpen(true)}
              type="button"
            >
              <SlidersHorizontal aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {alone ? (
        <div className="gs-invite">
          <strong className="gs-invite__code">{session.joinCode}</strong>
          <p>Friends join with this code, or the link</p>
          <div className="gs-invite__actions">
            <Button
              aria-label={`Copy Group Study code ${session.joinCode}`}
              className="gs-btn gs-btn--secondary"
              onClick={onCopy}
              type="button"
              variant="outline"
            >
              {copied ? (
                <Check aria-hidden="true" />
              ) : (
                <Copy aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy code"}
            </Button>
            <Button
              className="gs-btn gs-btn--primary"
              onClick={onShare}
              type="button"
            >
              <Share aria-hidden="true" /> Share link
            </Button>
          </div>
        </div>
      ) : (
        <div className="gs-code-row">
          <span>Code</span>
          <strong>{session.joinCode}</strong>
          <button
            aria-label={`Copy Group Study code ${session.joinCode}`}
            className="gs-pill-btn"
            onClick={onCopy}
            type="button"
          >
            {copied ? (
              <Check aria-hidden="true" />
            ) : (
              <Copy aria-hidden="true" />
            )}
            {copied ? "Copied" : "Copy"}
          </button>
          <button
            aria-label="Share invite link"
            className="gs-pill-btn gs-pill-btn--icon"
            onClick={onShare}
            type="button"
          >
            <Share aria-hidden="true" />
          </button>
        </div>
      )}

      {session.isHost && session.joinRequests.length > 0 ? (
        <ul aria-label="Asking to join" className="gs-requests">
          {session.joinRequests.map((request) => (
            <li key={request.id}>
              <Avatar id={request.userId} name={request.name} />
              <div>
                <strong>{request.name.split(/\s+/u)[0]} wants in</strong>
                <span>Asked {ago(request.createdAt, nowMs)}</span>
              </div>
              <button
                className="gs-pill-btn"
                disabled={isPending}
                onClick={() =>
                  run(() =>
                    respondToJoinRequestAction({
                      action: "reject",
                      requestId: request.id,
                      roomId: session.id,
                    }),
                  )
                }
                type="button"
              >
                Decline
              </button>
              <button
                className="gs-pill-btn gs-pill-btn--primary"
                disabled={isPending}
                onClick={() =>
                  run(() =>
                    respondToJoinRequestAction({
                      action: "approve",
                      requestId: request.id,
                      roomId: session.id,
                    }),
                  )
                }
                type="button"
              >
                Let in
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {!alone ? (
        <ul aria-label="Studying now" className="gs-people">
          {session.participants.map((participant) => (
            <li data-state={participant.status} key={participant.id}>
              <Avatar id={participant.userId} name={participant.name} />
              <div className="gs-people__who">
                <strong>
                  {participant.name.split(/\s+/u)[0]}
                  {participant.isCurrentUser ? <small>You</small> : null}
                  {participant.isHost ? <small data-host="">Host</small> : null}
                </strong>
                <span
                  className={
                    privacyMode ? "group-study-person__subject--masked" : ""
                  }
                  title={
                    privacyMode && participant.isCurrentUser
                      ? `Your task: ${participant.subject}`
                      : undefined
                  }
                >
                  {privacyMode ? "Focusing" : participant.subject}
                </span>
              </div>
              <div className="gs-people__clock">
                <strong>
                  {formatClock(participantElapsed(participant, nowMs))}
                </strong>
                <span>
                  <span aria-hidden="true" />
                  {participant.status === "running" ? "Focusing" : "Paused"}
                </span>
              </div>
              {session.isHost && !participant.isCurrentUser ? (
                <button
                  aria-haspopup="dialog"
                  aria-label={`Options for ${participant.name}`}
                  className="gs-more"
                  onClick={() => setPersonId(participant.id)}
                  type="button"
                >
                  <MoreHorizontal aria-hidden="true" />
                </button>
              ) : session.isHost ? (
                <span aria-hidden="true" className="gs-more gs-more--blank" />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {session.activities.length > 0 ? (
        <details className="gs-activity">
          <summary>
            <span>Activity</span>
            {latest ? (
              <small>
                {latest.name.split(/\s+/u)[0]} {shortActivity(latest)} ·{" "}
                {ago(latest.occurredAt, nowMs)}
              </small>
            ) : null}
            <ChevronDown aria-hidden="true" />
          </summary>
          <ActivityList activities={session.activities} timezone={timezone} />
        </details>
      ) : null}

      {session.isHost ? (
        <ManageRoom
          onClose={() => setManageOpen(false)}
          open={manageOpen}
          session={session}
        />
      ) : null}
      <GsSheet
        description="Remove or block this person."
        onClose={() => setPersonId(null)}
        open={person !== null}
        title={person?.name ?? "Person"}
      >
        {person ? (
          <div className="gs-form">
            <p className="gs-person-line">
              {privacyMode ? "Focusing" : person.subject} ·{" "}
              {formatClock(participantElapsed(person, nowMs))} focused
            </p>
            <div className="gs-choices">
              <button
                disabled={isPending}
                onClick={() => {
                  setPersonId(null)
                  run(() =>
                    moderateGroupStudyParticipantAction({
                      action: "removed",
                      participantId: person.id,
                      roomId: session.id,
                    }),
                  )
                }}
                type="button"
              >
                <UserMinus aria-hidden="true" />
                <span>
                  <strong>Remove from room</strong>
                  <span>They can join again with the code</span>
                </span>
              </button>
              <button
                data-danger=""
                disabled={isPending}
                onClick={() => {
                  setPersonId(null)
                  run(() =>
                    moderateGroupStudyParticipantAction({
                      action: "blocked",
                      participantId: person.id,
                      roomId: session.id,
                    }),
                  )
                }}
                type="button"
              >
                <Ban aria-hidden="true" />
                <span>
                  <strong>Block</strong>
                  <span>They can&apos;t come back to this room</span>
                </span>
              </button>
            </div>
            <Button
              className="gs-btn gs-btn--secondary"
              onClick={() => setPersonId(null)}
              type="button"
              variant="outline"
            >
              Cancel
            </Button>
          </div>
        ) : null}
      </GsSheet>
    </div>
  )
}

function shortActivity(activity: GroupStudyActivityView) {
  switch (activity.action) {
    case "joined":
      return "joined"
    case "paused":
      return "paused"
    case "resumed":
      return "resumed"
    case "left":
      return "left"
    case "removed":
      return "was removed"
    case "blocked":
      return "was blocked"
  }
}

function ActivityList({
  activities,
  timezone,
}: Readonly<{
  activities: readonly GroupStudyActivityView[]
  timezone: string
}>) {
  return (
    <ol className="gs-activity__list">
      {activities.map((activity) => (
        <li data-action={activity.action} key={activity.id}>
          <span aria-hidden="true" />
          <p>
            <strong>{activity.name}</strong> {activityCopy(activity)}
          </p>
          <time dateTime={activity.occurredAt}>
            {formatTimeOfDay(activity.occurredAt, timezone)}
          </time>
        </li>
      ))}
    </ol>
  )
}

/** The host's settings, in one sheet: name, subject, size, and access. */
function ManageRoom({
  onClose,
  open,
  session,
}: Readonly<{
  onClose: () => void
  open: boolean
  session: GroupStudySessionView
}>) {
  const router = useRouter()
  const [name, setName] = useState(session.name)
  const [subject, setSubject] = useState(session.subject)
  const [limit, setLimit] = useState(session.participantLimit)
  const [isPending, startTransition] = useTransition()

  function act(
    task: () => Promise<{ ok: boolean; error?: { message: string } }>,
    done?: string,
    close = false,
  ) {
    startTransition(async () => {
      const result = await task()
      if (!result.ok) {
        toast.error(result.error?.message ?? "That didn't work. Try again.")
        return
      }
      if (done) toast.success(done)
      if (close) onClose()
      router.refresh()
    })
  }

  return (
    <GsSheet
      description="Change the room's name, subject and size, and who can join."
      onClose={onClose}
      open={open}
      title="Manage room"
    >
      <form
        className="gs-form"
        onSubmit={(event) => {
          event.preventDefault()
          act(
            () =>
              updateGroupStudySettingsAction({
                name,
                participantLimit: limit,
                roomId: session.id,
                subject,
              }),
            "Room updated",
            true,
          )
        }}
      >
        <label className="gs-label" htmlFor="active-group-study-name">
          Room name
        </label>
        <Input
          className="gs-input"
          disabled={isPending}
          id="active-group-study-name"
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          required
          value={name}
        />
        <label className="gs-label" htmlFor="active-group-study-objective">
          What you&apos;re studying
        </label>
        <Input
          className="gs-input"
          disabled={isPending}
          id="active-group-study-objective"
          maxLength={160}
          onChange={(event) => setSubject(event.target.value)}
          required
          value={subject}
        />
        <Stepper
          disabled={isPending}
          label="People"
          max={20}
          min={Math.max(2, session.participants.length)}
          onChange={setLimit}
          value={limit}
        />
        <div className="gs-settings">
          <div>
            <span>
              <strong id="gs-ask-label">Ask before joining</strong>
              <span>New people need your OK</span>
            </span>
            <button
              aria-checked={session.joinLocked}
              aria-labelledby="gs-ask-label"
              className="gs-switch"
              disabled={isPending}
              onClick={() =>
                act(
                  () =>
                    setGroupStudyJoinLockedAction({
                      joinLocked: !session.joinLocked,
                      roomId: session.id,
                    }),
                  session.joinLocked
                    ? "Anyone with the code can join"
                    : "People now ask before joining",
                )
              }
              role="switch"
              type="button"
            >
              <span aria-hidden="true" />
            </button>
          </div>
          <div>
            <span>
              <strong>New code</strong>
              <span>The old code and link stop working</span>
            </span>
            <button
              aria-label="Make a new join code"
              className="gs-icon-btn"
              disabled={isPending}
              onClick={() =>
                act(
                  () =>
                    regenerateGroupStudyJoinCodeAction({ roomId: session.id }),
                  "New code ready",
                )
              }
              type="button"
            >
              <RefreshCw aria-hidden="true" />
            </button>
          </div>
        </div>
        <Button
          className="gs-btn gs-btn--primary"
          disabled={isPending}
          type="submit"
        >
          Save changes
        </Button>
      </form>
    </GsSheet>
  )
}

/** Leaving stops your timer; the host can also end the room for everyone. */
function LeaveRoom({
  nowMs,
  onEnded,
  onLeave,
  session,
}: Readonly<{
  nowMs: number
  onEnded: (participantCount: number, hostElapsedMs: number) => void
  onLeave?: ((savedLabel: string | null) => void) | undefined
  session: GroupStudySessionView
}>) {
  const router = useRouter()
  const [open, setOpen] = useState<"end" | "leave" | null>(null)
  const [isPending, startTransition] = useTransition()
  const you = session.participants.find((p) => p.isCurrentUser)
  const saved = you
    ? formatCompactDuration(participantElapsed(you, nowMs))
    : null

  function confirmEndRoom() {
    startTransition(async () => {
      const result = await endGroupStudySessionAction({ roomId: session.id })
      if (!result.ok) {
        toast.error(result.error.message)
        return
      }
      setOpen(null)
      onEnded(result.data.participantCount, result.data.hostElapsedMs)
      router.refresh()
    })
  }

  return (
    <>
      <div className="gs-room-exit">
        {onLeave ? (
          <button
            aria-haspopup="dialog"
            className={`gs-leave${session.isHost ? " gs-leave--muted" : ""}`}
            onClick={() => setOpen("leave")}
            type="button"
          >
            <LogOut aria-hidden="true" /> Leave room
          </button>
        ) : null}
        {session.isHost ? (
          <button
            aria-haspopup="dialog"
            className="gs-leave"
            disabled={isPending}
            onClick={() => setOpen("end")}
            type="button"
          >
            <Power aria-hidden="true" /> End room
          </button>
        ) : null}
      </div>
      <GsSheet
        description="Your timer stops and your time is saved."
        onClose={() => setOpen(null)}
        open={open === "leave"}
        title={`Leave ${session.name}?`}
      >
        <div className="gs-form">
          <p className="gs-leave__copy">
            Your timer stops
            {saved ? (
              <>
                {" "}
                and <b>{saved}</b> is saved to today
              </>
            ) : null}
            . The room carries on without you.
          </p>
          <div className="gs-leave__actions">
            <Button
              className="gs-btn gs-btn--secondary"
              onClick={() => setOpen(null)}
              type="button"
              variant="outline"
            >
              Stay
            </Button>
            <Button
              className="gs-btn gs-btn--danger"
              onClick={() => {
                setOpen(null)
                onLeave?.(saved)
              }}
              type="button"
            >
              <LogOut aria-hidden="true" /> Leave room
            </Button>
          </div>
        </div>
      </GsSheet>
      {session.isHost ? (
        <GsSheet
          description="Closes the room for everyone and saves all focus time."
          onClose={() => setOpen(null)}
          open={open === "end"}
          title={`End ${session.name}?`}
        >
          <div className="gs-form">
            <p className="gs-leave__copy">
              Everyone&apos;s timer stops
              {saved ? (
                <>
                  {" "}
                  and your <b>{saved}</b> is saved to today
                </>
              ) : null}
              . The room closes for everyone.
            </p>
            <div className="gs-leave__actions">
              <Button
                className="gs-btn gs-btn--secondary"
                disabled={isPending}
                onClick={() => setOpen(null)}
                type="button"
                variant="outline"
              >
                Keep open
              </Button>
              <Button
                className="gs-btn gs-btn--danger"
                disabled={isPending}
                onClick={confirmEndRoom}
                type="button"
              >
                <Power aria-hidden="true" /> End room
              </Button>
            </div>
          </div>
        </GsSheet>
      ) : null}
    </>
  )
}

/** Rooms you were in today; each opens to its summary. */
function RoomsToday({
  history,
  privacyMode,
  timezone,
}: Readonly<{
  history: readonly GroupStudyHistoryView[]
  privacyMode: boolean
  timezone: string
}>) {
  return (
    <div className="gs-history">
      <div className="gs-history__head">
        <h3>Rooms today</h3>
        <span>{history.length}</span>
      </div>
      <ul>
        {history.map((room) => (
          <li key={room.id}>
            <details className="gs-card gs-history__room">
              <summary>
                <span aria-hidden="true" className="gs-faces">
                  {room.participants.slice(0, 3).map((participant) => (
                    <Avatar
                      id={participant.userId}
                      key={participant.userId}
                      name={participant.name}
                      small
                    />
                  ))}
                </span>
                <span className="gs-history__text">
                  <strong>
                    {room.name}
                    {room.endedAt ? null : <small>Still open</small>}
                  </strong>
                  <span>
                    {privacyMode ? "Focusing" : room.subject} ·{" "}
                    {formatTimeOfDay(room.joinedAt, timezone)} –{" "}
                    {formatTimeOfDay(room.leftAt, timezone)}
                  </span>
                </span>
                <strong className="gs-history__total">
                  {room.endedAt
                    ? formatCompactDuration(room.totalFocusMs)
                    : formatCompactDuration(
                        room.participants.reduce(
                          (total, participant) => total + participant.totalMs,
                          0,
                        ),
                      )}
                </strong>
              </summary>
              {room.endedAt ? (
                <>
                  <div className="gs-history__metrics">
                    <div>
                      <strong>
                        {formatCompactDuration(room.totalFocusMs)}
                      </strong>
                      <span>Focus, all</span>
                    </div>
                    <div>
                      <strong>
                        {formatCompactDuration(room.durationMs ?? 0)}
                      </strong>
                      <span>Room open</span>
                    </div>
                    <div>
                      <strong>{room.participants.length}</strong>
                      <span>People</span>
                    </div>
                  </div>
                  <p className="sr-only">Final room summary</p>
                </>
              ) : (
                <p className="gs-history__pending">
                  The summary appears once everyone has left.
                </p>
              )}
              <ul className="gs-history__people">
                {room.participants.map((participant) => (
                  <li key={`${room.id}:${participant.userId}`}>
                    <Avatar id={participant.userId} name={participant.name} />
                    <strong>{participant.name}</strong>
                    <span>{formatCompactDuration(participant.totalMs)}</span>
                  </li>
                ))}
              </ul>
              {room.activities.length > 0 ? (
                <div className="gs-history__activity">
                  <span>Activity</span>
                  <ActivityList
                    activities={room.activities}
                    timezone={timezone}
                  />
                </div>
              ) : null}
            </details>
          </li>
        ))}
      </ul>
    </div>
  )
}
