"use client"

import { useEffect, useRef, useState, type ComponentProps } from "react"
import { toast } from "sonner"

import { loadHomeDay } from "@/features/today/application/home-actions"
import { HomeExperience } from "@/features/today/components/home-experience"
import type { HomeFacets, HomePage } from "@/features/today/types"

type HomeProps = ComponentProps<typeof HomeExperience>
type Marks = Readonly<Record<string, "missed" | "tasks">>

type Day = Readonly<{
  date: string
  history: HomeProps["history"]
  facets: HomeFacets
  pages: readonly HomePage[]
}>

/**
 * Home's days without page loads. Picking a day in the week strip moves the
 * header at once, shows that day's parts as skeletons in place, and swaps
 * the day in when it arrives: one small request, no full page render. Days
 * already seen come back instantly from memory. The address keeps
 * ?date= in step, so a reload or a shared link opens the same day.
 *
 * Whenever the server sends the page again (a refresh after a change, or a
 * real navigation), its data wins and the remembered days are dropped.
 */
export function TodayDays(
  props: Omit<HomeProps, "loadingDay" | "onDateNavigate">,
) {
  const fromServer: Day = {
    date: props.selectedDate,
    history: props.history,
    facets: props.facets,
    pages: props.initialPages,
  }
  const [day, setDay] = useState<Day>(fromServer)
  const [marks, setMarks] = useState<Marks>(props.weekMarks ?? {})
  const [pendingDate, setPendingDate] = useState<string | null>(null)
  const [lastServerPages, setLastServerPages] = useState(props.initialPages)
  const seen = useRef(new Map<string, Day>())
  const latest = useRef(0)

  if (lastServerPages !== props.initialPages) {
    setLastServerPages(props.initialPages)
    setDay(fromServer)
    setMarks(props.weekMarks ?? {})
    setPendingDate(null)
  }

  // Fresh server data makes remembered days stale.
  useEffect(() => {
    seen.current = new Map([[props.selectedDate, fromServer]])
    return () => {
      // A refresh or route change supersedes an in-flight day request.
      latest.current += 1
    }
    // Only when the server sends a new page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.initialPages])

  function showInAddress(date: string) {
    const url = new URL(window.location.href)
    url.searchParams.set("date", date)
    url.searchParams.delete("task")
    window.history.replaceState(null, "", url)
  }

  function pickDay(date: string) {
    const shown = pendingDate ?? day.date
    if (date === shown) return true
    showInAddress(date)
    const request = ++latest.current
    const remembered = seen.current.get(date)
    if (remembered) {
      setPendingDate(null)
      setDay(remembered)
      return true
    }
    setPendingDate(date)
    loadHomeDay({ date, labelId: props.activeLabelId })
      .then((loaded) => {
        if (request !== latest.current) return
        const next: Day = {
          date,
          history: loaded.history,
          facets: loaded.facets,
          pages: loaded.pages,
        }
        seen.current.set(date, next)
        setMarks((current) => ({ ...current, ...loaded.weekMarks }))
        setDay(next)
        setPendingDate(null)
      })
      .catch(() => {
        if (request !== latest.current) return
        toast.error("Could not open that day. Please try again.")
        setPendingDate(null)
        showInAddress(day.date)
      })
    return true
  }

  return (
    <HomeExperience
      {...props}
      facets={day.facets}
      history={day.history}
      focusedQuestId={
        day.date === props.selectedDate ? props.focusedQuestId : undefined
      }
      initialPages={day.pages}
      loadingDay={pendingDate !== null}
      onDateNavigate={pickDay}
      selectedDate={pendingDate ?? day.date}
      weekMarks={marks}
    />
  )
}
