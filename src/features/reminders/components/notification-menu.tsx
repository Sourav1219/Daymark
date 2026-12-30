"use client"

import { useEffect, useMemo, useState, useSyncExternalStore } from "react"
import { flushSync } from "react-dom"
import Link from "next/link"
import { useRouter } from "next/navigation"
import {
  ArrowUpRight,
  Bell,
  Check,
  CheckCheck,
  Clock3,
  Inbox,
} from "lucide-react"

import { toast } from "sonner"
import { markNotificationReadAction } from "@/features/reminders/application/actions"
import { Button } from "@/components/ui/button"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import {
  focusTodayTaskEvent,
  questHomeHref,
  todayTaskElementId,
} from "@/features/quests/domain/quest-links"
import { localDateForInstant } from "@/features/progression/domain/progression"
import { deadlineMessage } from "@/features/reminders/domain/deadline-message"
import type {
  DueSoonQuestView,
  ReminderInboxData,
} from "@/features/reminders/domain/types"
import { formatZonedDateTime } from "@/features/reminders/domain/timezone"
import {
  cookieConsentChangedEvent,
  hasPreferenceStorageConsent,
  readDeadlineStorageKey,
} from "@/features/privacy/client/optional-browser-storage"
import { cn } from "@/lib/utils"

const readDeadlineStorageEvent = "questly:read-deadline-alerts-changed"
const deadlineWindowMs = 30 * 60_000

type InboxAlert = DueSoonQuestView & {
  scheduled?: boolean
  notificationIds?: string[]
}

type InboxController = Readonly<{
  dueSoonQuests: readonly InboxAlert[]
  markAllRead: () => void
  markDeadlineRead: (id: string) => void
  now: number
  unreadCount: number
}>

type ReminderInboxProps = Readonly<{
  inbox: ReminderInboxData
  referenceNow: string
  timezone: string
}>

function deadlineAlertId(quest: InboxAlert): string {
  if (quest.scheduled) return `notification:${quest.notificationIds?.[0]}`
  return `${quest.id}:${quest.dueAt}`
}

function readStoredDeadlineSnapshot(): string {
  if (typeof window === "undefined" || !hasPreferenceStorageConsent())
    return "[]"

  try {
    const stored = window.localStorage.getItem(readDeadlineStorageKey)
    return stored ?? "[]"
  } catch {
    return "[]"
  }
}

function storeReadDeadlineIds(ids: ReadonlySet<string>) {
  if (!hasPreferenceStorageConsent()) return

  try {
    window.localStorage.setItem(
      readDeadlineStorageKey,
      JSON.stringify(Array.from(ids).slice(-100)),
    )
    window.dispatchEvent(new Event(readDeadlineStorageEvent))
  } catch {
    // The inbox remains usable when storage is blocked or unavailable.
  }
}

function subscribeToReadDeadlines(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange)
  window.addEventListener(readDeadlineStorageEvent, onStoreChange)
  window.addEventListener(cookieConsentChangedEvent, onStoreChange)
  return () => {
    window.removeEventListener("storage", onStoreChange)
    window.removeEventListener(readDeadlineStorageEvent, onStoreChange)
    window.removeEventListener(cookieConsentChangedEvent, onStoreChange)
  }
}

function useReminderInbox({
  inbox,
  referenceNow,
}: Pick<ReminderInboxProps, "inbox" | "referenceNow">): InboxController {
  const router = useRouter()
  const [now, setNow] = useState(() => new Date(referenceNow).getTime())
  const [sessionReadDeadlineIds, setSessionReadDeadlineIds] = useState<
    ReadonlySet<string>
  >(() => new Set())
  const storedDeadlineSnapshot = useSyncExternalStore(
    subscribeToReadDeadlines,
    readStoredDeadlineSnapshot,
    () => "[]",
  )
  const storedReadDeadlineIds = useMemo<ReadonlySet<string>>(() => {
    try {
      const ids: unknown = JSON.parse(storedDeadlineSnapshot)
      return new Set(
        Array.isArray(ids) ? ids.filter((id) => typeof id === "string") : [],
      )
    } catch {
      return new Set()
    }
  }, [storedDeadlineSnapshot])
  const readDeadlineIds = useMemo(
    () => new Set([...storedReadDeadlineIds, ...sessionReadDeadlineIds]),
    [sessionReadDeadlineIds, storedReadDeadlineIds],
  )

  useEffect(() => {
    // Local tick only. This keeps countdown copy live and costs nothing — it
    // must not trigger a server round trip.
    const tickTimer = window.setInterval(() => setNow(Date.now()), 30_000)

    // Refresh only on a real user return to the tab. Keeping a tab visible no
    // longer creates periodic server renders.
    function refreshWhenVisible() {
      if (document.visibilityState !== "visible") return
      setNow(Date.now())
      router.refresh()
    }

    document.addEventListener("visibilitychange", refreshWhenVisible)

    return () => {
      window.clearInterval(tickTimer)
      document.removeEventListener("visibilitychange", refreshWhenVisible)
    }
  }, [router])

  useEffect(() => {
    const at = inbox.refreshAt
    if (!at) return
    const delay = at - Date.now()
    if (delay > 2147483647) return
    const timer = window.setTimeout(
      () => {
        if (document.visibilityState === "visible") {
          setNow(Date.now())
          router.refresh()
        }
      },
      Math.max(0, delay),
    )
    return () => window.clearTimeout(timer)
  }, [inbox.refreshAt, router])

  const activeDueSoonQuests = inbox.dueSoonQuests.filter((quest) => {
    const remaining = new Date(quest.dueAt).getTime() - now
    return remaining > 0 && remaining < deadlineWindowMs
  })
  const alerts = new Map<string, InboxAlert>()
  for (const task of activeDueSoonQuests) {
    if (!readDeadlineIds.has(deadlineAlertId(task))) alerts.set(task.id, task)
  }
  for (const item of inbox.notifications ?? []) {
    const alert = alerts.get(item.questId) ?? {
      id: item.questId,
      title: item.questTitle,
      dueAt: item.createdAt,
      scheduled: true,
    }
    alerts.set(item.questId, {
      ...alert,
      notificationIds: [...(alert.notificationIds ?? []), item.id],
    })
  }
  const dueSoonQuests = [...alerts.values()]
  async function markRead(items: InboxAlert[]) {
    const ids = items.flatMap((item) => item.notificationIds ?? [])
    if (ids.length) {
      try {
        const result = await markNotificationReadAction({ notificationId: ids })
        if (!result.ok) throw new Error(result.error.message)
      } catch {
        toast.error("Could not mark reminders read. Please retry.")
        return
      }
    }
    const next = new Set(readDeadlineIds)
    for (const item of items)
      if (!item.scheduled) next.add(deadlineAlertId(item))
    setSessionReadDeadlineIds(next)
    storeReadDeadlineIds(next)
  }

  return {
    dueSoonQuests,
    markAllRead: () => void markRead(dueSoonQuests),
    markDeadlineRead: (id) =>
      void markRead(
        dueSoonQuests.filter((task) => deadlineAlertId(task) === id),
      ),
    now,
    unreadCount: dueSoonQuests.length,
  }
}

function InboxList({
  compact = false,
  controller,
  onOpenTask,
  timezone,
}: Readonly<{
  compact?: boolean
  controller: InboxController
  onOpenTask?: ((questId: string) => void) | undefined
  timezone: string
}>) {
  const { dueSoonQuests, markDeadlineRead, now } = controller

  if (!dueSoonQuests.length) {
    if (compact) {
      return (
        <div className="notification-quiet">
          <span aria-hidden="true" className="notification-quiet__icon">
            <Bell />
          </span>
          <p>No alerts right now</p>
          <small>Tasks ending within 30 minutes show up here.</small>
        </div>
      )
    }

    return (
      <div className="notification-empty">
        <span className="notification-empty__icon">
          <Inbox aria-hidden="true" />
        </span>
        <p>You&apos;re all caught up</p>
        <small>
          Open tasks with less than 30 minutes remaining will appear here.
        </small>
      </div>
    )
  }

  if (compact) {
    const timeOfDay = new Intl.DateTimeFormat("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timezone,
    })

    return (
      <ul aria-label="Reminder inbox" className="notification-rows">
        {dueSoonQuests.map((quest) => {
          const alertId = deadlineAlertId(quest)
          const minutesLeft = Math.ceil(
            (new Date(quest.dueAt).getTime() - now) / 60_000,
          )

          return (
            <li key={alertId}>
              <article
                aria-label={`${quest.title} ${quest.scheduled ? "reminder" : "deadline alert"}`}
                className="notification-row"
              >
                {/* The whole row opens the task on its day, scrolled to
                    and focused; the tick beside it only marks it read. */}
                <Link
                  aria-label={`Open task: ${quest.title}`}
                  className="notification-row__link"
                  href={questHomeHref(
                    quest.id,
                    quest.scheduled
                      ? undefined
                      : localDateForInstant(new Date(quest.dueAt), timezone),
                  )}
                  onClick={() => onOpenTask?.(quest.id)}
                >
                  <span
                    aria-hidden="true"
                    className="notification-row__left"
                    data-urgent={
                      (!quest.scheduled && minutesLeft <= 10) || undefined
                    }
                  >
                    {quest.scheduled ? (
                      <Bell aria-hidden="true" size={16} />
                    ) : minutesLeft < 1 ? (
                      "Now"
                    ) : (
                      `${minutesLeft}m`
                    )}
                  </span>
                  <span className="notification-row__text">
                    <span className="notification-row__title">
                      {quest.title}
                      <span className="notification-row__dot">
                        <span className="sr-only">Unread</span>
                      </span>
                    </span>
                    <span className="notification-row__due">
                      {quest.scheduled ? "Reminded" : "Due"}{" "}
                      <time dateTime={quest.dueAt}>
                        {timeOfDay.format(new Date(quest.dueAt))}
                      </time>
                    </span>
                    <span className="sr-only">
                      {quest.scheduled
                        ? "Task reminder"
                        : deadlineMessage(quest.dueAt, now)}
                    </span>
                  </span>
                </Link>
                <button
                  aria-label="Mark read"
                  className="notification-row__read"
                  onClick={() => markDeadlineRead(alertId)}
                  type="button"
                >
                  <Check aria-hidden="true" />
                </button>
              </article>
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <ul
      aria-label="Reminder inbox"
      className={cn(
        "notification-list",
        compact && "notification-list--compact",
      )}
    >
      {dueSoonQuests.map((quest) => {
        const alertId = deadlineAlertId(quest)

        return (
          <li
            className={cn(
              "notification-item notification-item--unread",
              compact && "notification-item--compact",
            )}
            key={alertId}
          >
            <article
              aria-label={`${quest.title} ${quest.scheduled ? "reminder" : "deadline alert"}`}
            >
              <div className="notification-item__body">
                <span aria-hidden="true" className="notification-item__clock">
                  <Clock3 />
                </span>
                <div className="notification-item__content">
                  <div className="notification-item__title-row">
                    <p>{quest.title}</p>
                    <span className="notification-item__unread-dot">
                      <span className="sr-only">Unread</span>
                    </span>
                  </div>
                  <p className="notification-item__deadline">
                    {quest.scheduled
                      ? "Task reminder"
                      : deadlineMessage(quest.dueAt, now)}
                  </p>
                  <p className="notification-item__due">
                    {quest.scheduled ? "Reminded" : "Due"}{" "}
                    <time dateTime={quest.dueAt}>
                      {formatZonedDateTime(new Date(quest.dueAt), timezone)}
                    </time>
                  </p>
                </div>
              </div>
              <div
                className={cn(
                  "notification-item__actions",
                  compact && "notification-item__actions--compact",
                )}
              >
                <Button
                  asChild
                  className="notification-action notification-action--primary"
                  size="sm"
                  variant="outline"
                >
                  <Link
                    href={questHomeHref(
                      quest.id,
                      quest.scheduled
                        ? undefined
                        : localDateForInstant(new Date(quest.dueAt), timezone),
                    )}
                    onClick={() => onOpenTask?.(quest.id)}
                  >
                    Open task <ArrowUpRight aria-hidden="true" />
                  </Link>
                </Button>
                <Button
                  className="notification-action notification-action--quiet"
                  onClick={() => markDeadlineRead(alertId)}
                  size="sm"
                  type="button"
                  variant="ghost"
                >
                  <Check aria-hidden="true" /> Mark read
                </Button>
              </div>
            </article>
          </li>
        )
      })}
    </ul>
  )
}

function InboxToolbar({
  compact = false,
  controller,
}: Readonly<{ compact?: boolean; controller: InboxController }>) {
  if (compact && !controller.unreadCount) return null

  return (
    <div
      className={cn(
        "notification-toolbar",
        compact && "notification-toolbar--compact",
      )}
    >
      {!compact ? (
        <p aria-live="polite">
          {controller.unreadCount
            ? `${controller.unreadCount} unread ${controller.unreadCount === 1 ? "alert" : "alerts"}`
            : "No unread alerts"}
        </p>
      ) : null}
      {controller.unreadCount ? (
        <Button
          className="notification-action notification-action--quiet"
          onClick={controller.markAllRead}
          size="sm"
          type="button"
          variant="ghost"
        >
          <CheckCheck aria-hidden="true" /> Mark all read
        </Button>
      ) : null}
    </div>
  )
}

export function ReminderInboxPanel(props: ReminderInboxProps) {
  const controller = useReminderInbox(props)

  return (
    <div className="notification-inbox-panel">
      <InboxToolbar controller={controller} />
      <InboxList controller={controller} timezone={props.timezone} />
    </div>
  )
}

export function NotificationMenu(props: ReminderInboxProps) {
  const controller = useReminderInbox(props)
  const [open, setOpen] = useState(false)
  const router = useRouter()

  function closeAndFocusTask(questId: string) {
    flushSync(() => setOpen(false))
    window.dispatchEvent(
      new CustomEvent(focusTodayTaskEvent, { detail: questId }),
    )
    window.requestAnimationFrame(() => {
      const task = document.getElementById(todayTaskElementId(questId))
      if (!task) return

      const reducedMotion =
        window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false
      task.scrollIntoView?.({
        behavior: reducedMotion ? "auto" : "smooth",
        block: "center",
      })
      task.focus({ preventScroll: true })
    })
  }

  return (
    <Popover
      onOpenChange={(value) => {
        setOpen(value)
        if (value && navigator.onLine) router.refresh()
      }}
      open={open}
    >
      <PopoverTrigger asChild>
        <Button
          aria-label={`Open notifications${controller.unreadCount ? `, ${controller.unreadCount} unread` : ""}`}
          className="today-notification-button"
          size="icon-lg"
          type="button"
          variant="outline"
        >
          <Bell aria-hidden="true" />
          {controller.unreadCount ? (
            <span className="absolute -top-1 -right-1 grid min-w-5 place-items-center rounded-full bg-danger px-1 text-xs font-bold text-white">
              {Math.min(controller.unreadCount, 9)}
              {controller.unreadCount > 9 ? "+" : null}
            </span>
          ) : null}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        align="end"
        aria-describedby="notification-popover-description"
        aria-labelledby="notification-popover-title"
        className="notification-popover"
        collisionPadding={10}
        sideOffset={10}
      >
        <div className="notification-popover__header">
          <h2 id="notification-popover-title">Notifications</h2>
          <p className="sr-only" id="notification-popover-description">
            Tasks ending within 30 minutes
          </p>
          {controller.unreadCount ? (
            <button
              className="notification-popover__mark-all"
              onClick={controller.markAllRead}
              type="button"
            >
              Mark all read
            </button>
          ) : null}
        </div>
        <div className="notification-popover__content">
          <InboxList
            compact
            controller={controller}
            onOpenTask={closeAndFocusTask}
            timezone={props.timezone}
          />
        </div>
      </PopoverContent>
    </Popover>
  )
}
