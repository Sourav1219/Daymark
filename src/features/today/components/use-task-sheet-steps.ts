import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type UIEvent,
} from "react"

import type { QuestFormStep } from "@/features/quests/components/quest-create-form"

/** Each grow: long enough to follow, short enough not to wait. */
const growMs = 420
const growEase = "cubic-bezier(0.22, 1, 0.36, 1)"
/** When appears once typing pauses, so the sheet does not move mid-word. */
const titlePauseMs = 450
/** The scroll thumb fades this long after scrolling stops. */
const scrollIdleMs = 700

export function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  )
}

export function useTaskSheetSteps(
  initialStep: QuestFormStep,
  prefilled: boolean,
) {
  const [step, setStep] = useState<QuestFormStep>(initialStep)
  const [hasTitle, setHasTitle] = useState(prefilled)
  const sheetRef = useRef<HTMLDivElement>(null)
  const fromHeight = useRef<number | null>(null)
  const titleTimer = useRef(0)
  const scrollTimer = useRef(0)

  useEffect(
    () => () => {
      window.clearTimeout(titleTimer.current)
      window.clearTimeout(scrollTimer.current)
    },
    [],
  )

  // Editing starts with a title already in place. Give it the same pause
  // as a newly typed title, restarting the timer if typing begins.
  useEffect(() => {
    if (prefilled && initialStep === 1) {
      titleTimer.current = window.setTimeout(() => advance(2), titlePauseMs)
    }
  }, [prefilled, initialStep])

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

  function cancelAdvance() {
    window.clearTimeout(titleTimer.current)
  }

  return {
    cancelAdvance,
    step,
    hasTitle,
    sheetRef,
    advance,
    onClick,
    onInput,
    onScroll,
  }
}
