"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { Plus, X } from "lucide-react"
import { useEffect, useState, type ReactNode } from "react"

import { primaryNavigationItems } from "@/components/shell/navigation-config"
import {
  useNewTask,
  useNewTaskOpen,
} from "@/components/shell/new-task-provider"
import { tabIcons } from "@/components/shell/tab-icons"
import {
  useShellStatus,
  type ShellSignals,
} from "@/components/shell/use-shell-status"
import {
  getSessionLength,
  getSessionMode,
} from "@/features/timer/domain/timer-modes"

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`)
}

export function BottomTabBar() {
  const pathname = usePathname()
  // The tab the user just tapped, recorded against the page they tapped it
  // on. Until the new page arrives the bar already shows that tab as active,
  // so a tap answers at once even while the server is still working. Once the
  // pathname changes the record no longer matches and is ignored.
  const [tapped, setTapped] = useState<{ from: string; href: string } | null>(
    null,
  )
  const shownPath = tapped && tapped.from === pathname ? tapped.href : pathname
  const activeIndex = primaryNavigationItems.findIndex(({ href }) =>
    isActive(shownPath, href),
  )
  const signals = useShellStatus(pathname)
  const newTask = useNewTask()
  const tabs = primaryNavigationItems.map((item) => (
    <TabLink
      active={isActive(shownPath, item.href)}
      current={isActive(pathname, item.href)}
      item={item}
      key={item.href}
      signals={signals}
      onNavigate={() => {
        if (!isActive(pathname, item.href)) {
          setTapped({ from: pathname, href: item.href })
        }
      }}
    />
  ))
  const middle = Math.ceil(tabs.length / 2)
  const sheetOpen = useNewTaskOpen()

  return (
    <nav
      aria-label="Primary navigation"
      className="app-tabbar"
      data-active-index={activeIndex >= 0 ? activeIndex : "none"}
      data-new-task-open={sheetOpen}
    >
      {tabs.slice(0, middle)}
      {/* New task, raised in the middle: it opens the sheet over whatever
      page you are on, so you stay where you were. While the sheet is open
      it turns into ×, and one more tap closes it. */}
      <button
        aria-expanded={sheetOpen}
        aria-haspopup="dialog"
        aria-label={sheetOpen ? "Close New task" : "New task"}
        className="tab-item tab-new"
        data-open={sheetOpen}
        onClick={() => (sheetOpen ? newTask?.close() : newTask?.open())}
        type="button"
      >
        <span aria-hidden="true" className="tab-new__button">
          {sheetOpen ? (
            <X key="close" strokeWidth={2.6} />
          ) : (
            <Plus key="open" strokeWidth={2.6} />
          )}
        </span>
        <span aria-hidden="true" className="tab-label">
          {sheetOpen ? "Close" : "New"}
        </span>
      </button>
      {tabs.slice(middle)}
    </nav>
  )
}

/**
 * A ring around the Timer icon while a focus session is running or paused:
 * it fills toward the end of a Pomodoro, Deep Work or Break block, and
 * turns as an open loop for a Stopwatch. Grey while paused.
 */
function TimerRing({
  children,
  serverOffset,
  timer,
}: Readonly<{
  children: ReactNode
  serverOffset: number
  timer: NonNullable<ShellSignals["timer"]>
}>) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (timer.status !== "running") return
    const tick = window.setInterval(() => setNow(Date.now()), 5_000)
    return () => window.clearInterval(tick)
  }, [timer.status, timer.id])

  const targetMs =
    (timer.durationMinutes ??
      getSessionLength(timer.id, timer.mode ?? getSessionMode(timer.id))) *
    60_000
  const runningFor =
    timer.status === "running" && timer.lastStartedAt
      ? Math.max(0, now + serverOffset - Date.parse(timer.lastStartedAt))
      : 0
  const elapsed = timer.accumulatedMs + runningFor
  const progress = targetMs > 0 ? Math.min(1, elapsed / targetMs) : null

  return (
    <span
      className="tab-timer-ring"
      data-kind={progress === null ? "open" : "countdown"}
      data-status={timer.status}
    >
      <svg aria-hidden="true" viewBox="0 0 36 36">
        <circle className="tab-timer-ring__track" cx="18" cy="18" r="16" />
        <circle
          className="tab-timer-ring__arc"
          cx="18"
          cy="18"
          pathLength={100}
          r="16"
          strokeDasharray={`${progress === null ? 28 : Math.max(3, progress * 100)} 100`}
        />
      </svg>
      {children}
    </span>
  )
}

function TabLink({
  active,
  current,
  item,
  onNavigate,
  signals,
}: Readonly<{
  active: boolean
  current: boolean
  item: (typeof primaryNavigationItems)[number]
  onNavigate: () => void
  signals: ShellSignals
}>) {
  // The bar's own icon pair (outline, and solid for the page you are on);
  // the shared Lucide icon only if a tab has none.
  const icons = tabIcons[item.href]
  const Icon = icons?.outline ?? item.icon
  const Solid = icons?.solid
  // The missed dot sits on Home, where the Missed list is, until the tasks
  // are dealt with. The timer ring hides on the Timer page, which shows it.
  const missed = item.href === "/today" ? signals.missedToday : 0
  const timer = item.href === "/timer" && !active ? signals.timer : null
  const labelNote = missed
    ? `, ${missed} missed today`
    : timer
      ? timer.status === "running"
        ? ", focus running"
        : ", focus paused"
      : ""
  const icon = icons ? (
    <Icon aria-hidden="true" />
  ) : (
    <Icon aria-hidden="true" strokeWidth={2} />
  )

  return (
    <Link
      aria-current={current ? "page" : undefined}
      className="tab-item"
      data-active={active}
      href={item.href}
      onClick={(event) => {
        // Only a plain click navigates in this tab; modified clicks open a
        // new tab and must not move the highlight here.
        if (
          event.defaultPrevented ||
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return
        }
        onNavigate()
      }}
    >
      <span className="tab-icon">
        {active && Solid ? (
          <Solid data-filled="" />
        ) : timer ? (
          <TimerRing serverOffset={signals.serverOffset} timer={timer}>
            {icon}
          </TimerRing>
        ) : (
          icon
        )}
        {missed ? <span aria-hidden="true" className="tab-dot" /> : null}
      </span>
      <span className="tab-label">
        {item.label}
        {labelNote ? <span className="sr-only">{labelNote}</span> : null}
      </span>
    </Link>
  )
}
