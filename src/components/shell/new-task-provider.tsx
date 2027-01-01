"use client"

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useEffect,
  useState,
  type ReactNode,
} from "react"

import {
  TaskAddedNotice,
  type AddedTask,
  type SavedTask,
} from "@/features/today/components/task-added-notice"
import { resolveTodayDate } from "@/features/quests/domain/today-window"
import { formatZonedLocalInput } from "@/features/reminders/domain/timezone"
import { loadNewTaskOptions } from "@/features/today/application/home-actions"
import { NewTaskSheet } from "@/features/today/components/new-task-sheet"

type NewTaskControls = Readonly<{
  close: () => void
  open: () => void
  confirmUpdate: (task: SavedTask) => void
}>

// Opening/closing the sheet and starting the landing must not render the
// whole Home timeline while the card is moving.
const SheetOpenContext = createContext(false)
export const DeliveryContext = createContext<AddedTask | undefined>(undefined)
const NewTaskContext = createContext<NewTaskControls | null>(null)

/**
 * One New task sheet for the whole app, opened by the + in the bottom bar or
 * by any page (Home's empty day, for one). The custom types it offers load
 * when it first opens, so no page pays for them up front.
 */
export function NewTaskProvider({
  children,
  timezone,
}: Readonly<{ children: ReactNode; timezone: string }>) {
  const [isOpen, setIsOpen] = useState(false)
  const [options, setOptions] =
    useState<Awaited<ReturnType<typeof loadNewTaskOptions>>>()
  const [initialDate, setInitialDate] = useState<string>()

  const [added, setAdded] = useState<AddedTask>()
  function confirm(task: SavedTask) {
    setAdded({ ...task, phase: "waiting" })
  }
  const confirmUpdate = useCallback((task: SavedTask) => {
    setAdded({ ...task, change: "updated", phase: "waiting" })
  }, [])

  const reveal = useCallback((id: string, found: boolean) => {
    setAdded((current) =>
      current?.id === id && current.phase === "waiting"
        ? { ...current, phase: found ? "landed" : "notice" }
        : current,
    )
  }, [])

  const dismiss = useCallback(() => setAdded(undefined), [])
  useEffect(() => {
    if (!added || added.phase === "waiting") return
    const timer = window.setTimeout(dismiss, 1750)
    return () => window.clearTimeout(timer)
  }, [added, dismiss])
  const open = useCallback(() => {
    setAdded(undefined)
    const url = new URL(window.location.href)
    const today = formatZonedLocalInput(new Date(), timezone).slice(0, 10)
    const requestedDate =
      url.pathname === "/today"
        ? (url.searchParams.get("date") ?? undefined)
        : undefined
    const date = resolveTodayDate(requestedDate, today, timezone)
    setInitialDate(date > today ? date : undefined)
    setIsOpen(true)
    void loadNewTaskOptions()
      .then(setOptions)
      .catch(() => {})
  }, [timezone])
  useEffect(() => {
    function followShortcut() {
      if (
        window.location.pathname !== "/today" ||
        window.location.hash !== "#new-task"
      )
        return
      window.history.replaceState(
        window.history.state,
        "",
        window.location.pathname + window.location.search,
      )
      open()
    }
    const frame = requestAnimationFrame(followShortcut)
    window.addEventListener("hashchange", followShortcut)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("hashchange", followShortcut)
    }
  }, [open])
  const close = useCallback(() => setIsOpen(false), [])
  const controls = useMemo(
    () => ({ close, open, confirmUpdate }),
    [close, open, confirmUpdate],
  )

  return (
    <NewTaskContext.Provider value={controls}>
      <SheetOpenContext.Provider value={isOpen}>
        <DeliveryContext.Provider
          value={added?.change === "updated" ? undefined : added}
        >
          {children}
        </DeliveryContext.Provider>
      </SheetOpenContext.Provider>
      {added && (
        <TaskAddedNotice
          key={`${added.change ?? "added"}:${added.id}`}
          task={added}
          sheetOpen={isOpen}
          onReveal={reveal}
          onDismiss={dismiss}
        />
      )}
      <NewTaskSheet
        onCreated={confirm}
        customTypes={options?.customTypes}
        initialDate={initialDate}
        onOpenChange={setIsOpen}
        open={isOpen}
        timezone={timezone}
      />
    </NewTaskContext.Provider>
  )
}

/** Opens the New task sheet; null outside the app frame (tests). */
export function useNewTask() {
  return useContext(NewTaskContext)
}

export function useNewTaskOpen() {
  return useContext(SheetOpenContext)
}
