"use client"

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type UIEvent,
} from "react"

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  QuestCreateForm,
  type QuestFormStep,
} from "@/features/quests/components/quest-create-form"
import type { QuestGateOption } from "@/features/quests/components/quest-form-fields"
import type { SavedTask } from "./task-added-notice"
import { useSheetDismiss } from "@/features/quests/components/use-sheet-dismiss"

import "@/app/styles/quest-studio.css"
import "@/app/styles/new-task-sheet.css"

/** Each grow: long enough to follow, short enough not to wait. */
const growMs = 420
const growEase = "cubic-bezier(0.22, 1, 0.36, 1)"
/** When appears once typing pauses, so the sheet does not move mid-word. */
const titlePauseMs = 450
/** The scroll thumb fades this long after scrolling stops. */
const scrollIdleMs = 700

// Attach to the portalled body when it mounts. Mobile browsers can pan
// the visible area as well as shorten it when the keyboard opens.
function fitTaskViewport(body: HTMLDivElement | null) {
  const viewport = window.visualViewport
  const sheet = body?.parentElement
  const frame = sheet?.closest("#app-device-viewport")
  if (!body || !viewport || !sheet || !frame) return

  let pending = 0
  const update = () => {
    const bounds = frame.getBoundingClientRect()
    const bottom = viewport.offsetTop + viewport.height
    const covered = Math.max(0, bounds.bottom - bottom)
    const top = Math.max(0, viewport.offsetTop - bounds.top)
    sheet.style.setProperty("--sheet-covered", `${covered}px`)
    sheet.style.setProperty("--sheet-top", `${top}px`)
    sheet.toggleAttribute("data-compact", viewport.height < 360)

    // The pinned Create button can obscure a field even when the browser
    // considers it visible. Scroll only the form, leaving the page still.
    const field = document.activeElement
    if (!body.contains(field) || !field?.matches("input, textarea, select"))
      return
    const footer = body.querySelector(".quest-create-card__footer")
    const limit = (footer ?? body).getBoundingClientRect()
    const rect = field.getBoundingClientRect()
    const start = body.getBoundingClientRect().top + 4
    const end = (footer ? limit.top : limit.bottom) - 4
    if (rect.top < start) body.scrollTop += rect.top - start
    else if (rect.bottom > end)
      body.scrollTop += Math.min(rect.bottom - end, rect.top - start)
  }
  const schedule = () => {
    cancelAnimationFrame(pending)
    pending = requestAnimationFrame(update)
  }
  update()
  viewport.addEventListener("resize", schedule)
  viewport.addEventListener("scroll", schedule)
  body.addEventListener("focusin", schedule)
  return () => {
    cancelAnimationFrame(pending)
    viewport.removeEventListener("resize", schedule)
    viewport.removeEventListener("scroll", schedule)
    body.removeEventListener("focusin", schedule)
  }
}

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

/**
 * Task creation from any page (the bottom bar's +), one step at a time: the sheet opens
 * small with just the title; When slides in once there is one; choosing
 * When brings Priority, Type, Notes and More options, and the sheet rises
 * to the full screen. Create stays pinned at the bottom throughout, ready
 * as soon as there is a title. The host confirms successful saves.
 */
export function NewTaskSheet({
  customTypes,
  gates,
  initialDate,
  onCreated,
  onOpenChange,
  open,
  timezone,
}: Readonly<{
  /** Custom type names already in use, offered when Custom is picked. */
  customTypes?: readonly string[] | undefined
  gates?: readonly QuestGateOption[] | undefined
  initialDate?: string | undefined
  onCreated?: ((task: SavedTask) => void) | undefined
  onOpenChange: (open: boolean) => void
  open: boolean
  timezone: string
}>) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      {open ? (
        <NewTaskSheetContent
          customTypes={customTypes}
          gates={gates}
          initialDate={initialDate}
          onCreated={onCreated}
          onClose={() => onOpenChange(false)}
          timezone={timezone}
        />
      ) : null}
    </Dialog>
  )
}

/**
 * The open sheet. Mounted fresh each time it opens, so it always starts at
 * the first step and its history entry (back closes it) lives as long.
 */
function NewTaskSheetContent({
  customTypes,
  gates,
  initialDate,
  onCreated,
  onClose,
  timezone,
}: Readonly<{
  customTypes?: readonly string[] | undefined
  gates?: readonly QuestGateOption[] | undefined
  initialDate?: string | undefined
  onCreated?: ((task: SavedTask) => void) | undefined
  onClose: () => void
  timezone: string
}>) {
  // A future Home date preselects When, but the sheet always opens on the title.
  const [step, setStep] = useState<QuestFormStep>(1)
  const [hasTitle, setHasTitle] = useState(false)
  const sheetRef = useRef<HTMLDivElement>(null)
  const fromHeight = useRef<number | null>(null)
  const titleTimer = useRef(0)
  const scrollTimer = useRef(0)
  const exitTimer = useRef(0)

  useEffect(
    () => () => {
      window.clearTimeout(titleTimer.current)
      window.clearTimeout(scrollTimer.current)
      window.clearTimeout(exitTimer.current)
    },
    [],
  )

  /** Shows the slim scroll thumb only while the form moves. Set on the
   * element directly, so scrolling never re-renders the form. */
  function onScroll(event: UIEvent<HTMLDivElement>) {
    const body = event.currentTarget
    body.dataset.scrolling = ""
    window.clearTimeout(scrollTimer.current)
    scrollTimer.current = window.setTimeout(() => {
      delete body.dataset.scrolling
    }, scrollIdleMs)
  }

  /** Move forward (never back) to a step, measuring for the grow. */
  function advance(next: QuestFormStep) {
    window.clearTimeout(titleTimer.current)
    setStep((current) => {
      if (next <= current) return current
      fromHeight.current =
        sheetRef.current?.getBoundingClientRect().height ?? null
      return next
    })
  }

  // Each step grows the sheet in a single animation, from the height it had
  // to the height it has now: measured once each side, so nothing is laid
  // out frame by frame.
  useLayoutEffect(() => {
    const sheet = sheetRef.current
    const from = fromHeight.current
    fromHeight.current = null
    if (!sheet || from === null) return
    const to = sheet.getBoundingClientRect().height
    if (
      Math.abs(to - from) < 2 ||
      prefersReducedMotion() ||
      typeof sheet.animate !== "function"
    ) {
      return
    }
    const growth = sheet.animate(
      [{ height: `${from}px` }, { height: `${to}px` }],
      { duration: growMs, easing: growEase },
    )
    return () => growth.cancel()
  }, [step])

  // The steps follow what is done in the form, read as events bubble up:
  // a typed title brings When; choosing When brings the rest.
  function onInput(event: FormEvent<HTMLDivElement>) {
    const target = event.target as HTMLInputElement
    if (target.name !== "title") return
    const filled = target.value.trim().length > 0
    setHasTitle(filled)
    window.clearTimeout(titleTimer.current)
    if (filled) {
      titleTimer.current = window.setTimeout(() => advance(2), titlePauseMs)
    }
  }

  function onClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement
    if (target.closest(".quest-when__days")) advance(3)
    const summary = target.closest(".quest-fields__advanced > summary")
    if (summary) revealOpened(event.currentTarget, summary.parentElement)
  }

  /** Opening More options brings its rows into view above the pinned
   * Create, instead of leaving them below the fold. */
  function revealOpened(body: HTMLElement, details: HTMLElement | null) {
    window.requestAnimationFrame(() => {
      if (!(details instanceof HTMLDetailsElement) || !details.open) return
      const footer = body.querySelector(".quest-create-card__footer")
      const limit = (footer ?? body).getBoundingClientRect().top - 8
      const overflow = details.getBoundingClientRect().bottom - limit
      if (overflow <= 0) return
      body.scrollTo({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        top: body.scrollTop + overflow,
      })
    })
  }

  // The form scrolls once grown, so a pull starts only from the top strip:
  // down closes, up shows every step at once.
  const { leaveThen, sheetProps } = useSheetDismiss({
    disabled: false,
    dragFrom: ".today-sheet__grip, .today-sheet__head",
    onClose,
    onPullUp: step < 3 ? () => advance(3) : undefined,
    open: true,
  })

  return (
    <DialogContent
      className="today-sheet"
      data-step={step}
      onOpenAutoFocus={(event) => {
        // Straight to the title, the first step.
        event.preventDefault()
        sheetRef.current
          ?.querySelector<HTMLInputElement>('input[name="title"]')
          ?.focus({ preventScroll: true })
      }}
      onPointerDownOutside={(event) => {
        // The bar's × closes the sheet itself; a press on it is not an
        // outside tap that should close (and then reopen) the sheet.
        const target = event.target as Element | null
        if (target?.closest?.(".tab-new")) event.preventDefault()
      }}
      overlayClassName="today-sheet__overlay"
      portalContainer={document.getElementById("app-device-viewport")}
      ref={sheetRef}
      {...sheetProps}
    >
      <div className="today-sheet__grip" aria-hidden="true" />
      <div className="today-sheet__head">
        <div>
          <DialogTitle className="today-sheet__title">New task</DialogTitle>
          <DialogDescription className="today-sheet__description">
            {step === 1
              ? "Start with a title. You can set a time next."
              : "Choose a day or keep it flexible."}
          </DialogDescription>
        </div>
        {/* The bar's × closes the sheet on screen, as do a swipe down and
        Esc; this one stays for screen readers and keyboards, which the
        open sheet keeps inside it. */}
        <button className="sr-only" onClick={onClose} type="button">
          Close
        </button>
      </div>
      <div
        className="today-sheet__body"
        ref={fitTaskViewport}
        onClick={onClick}
        onInput={onInput}
        onScroll={onScroll}
      >
        <QuestCreateForm
          customTypes={customTypes}
          gates={gates}
          initialDate={initialDate}
          onCreated={(task) => {
            leaveThen(() => {
              const sheet = sheetRef.current
              const button = sheet?.querySelector<HTMLButtonElement>(
                ".quest-composer__submit",
              )
              if (!sheet || !button || !onCreated) {
                onClose()
                return
              }
              window.clearTimeout(titleTimer.current)
              onCreated({
                ...task,
                origin: button.getBoundingClientRect(),
              })
              if (prefersReducedMotion()) {
                onClose()
                return
              }
              sheet.inert = true
              sheet.dataset.delivering = ""
              exitTimer.current = window.setTimeout(onClose, 340)
            })
          }}
          onOfflineQueued={onClose}
          step={step}
          submitDisabled={!hasTitle}
          timezone={timezone}
        />
      </div>
    </DialogContent>
  )
}
