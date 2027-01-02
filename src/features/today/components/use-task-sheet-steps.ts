import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type MouseEvent,
  type UIEvent,
} from "react"

import type { QuestFormStep } from "@/features/quests/components/quest-create-form"

/** Each grow: matches New task's crisp launch and smooth settle. */
const growMs = 380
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
  const pendingGrow = useRef<{
    top: number
    footerTop?: number | undefined
  } | null>(null)
  const titleTimer = useRef(0)
  const scrollTimer = useRef(0)

  useEffect(
    () => () => {
      window.clearTimeout(titleTimer.current)
      window.clearTimeout(scrollTimer.current)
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

  // Capture the actual positions, including any unfinished opening motion.
  // A quick second tap can arrive before the previous animation finishes.
  const advance = useCallback(
    (next: QuestFormStep) => {
      window.clearTimeout(titleTimer.current)
      if (next <= step) return
      const sheet = sheetRef.current
      if (sheet) {
        pendingGrow.current = {
          top: sheet.getBoundingClientRect().top,
          footerTop: sheet
            .querySelector(".quest-create-card__footer")
            ?.getBoundingClientRect().top,
        }
      }
      setStep((current) => (next > current ? next : current))
    },
    [step],
  )

  // A saved day (including Anytime) already satisfies the scheduling step.
  useEffect(() => {
    if (!prefilled || step !== 2 || !hasTitle) return
    titleTimer.current = window.setTimeout(
      () => advance(3),
      prefersReducedMotion() ? 0 : titlePauseMs,
    )
    return () => window.clearTimeout(titleTimer.current)
  }, [advance, prefilled, step, hasTitle])

  useLayoutEffect(() => {
    const sheet = sheetRef.current
    const before = pendingGrow.current
    pendingGrow.current = null
    if (!sheet || !before) return
    sheet.dataset.expanded = ""
    if (prefersReducedMotion() || typeof sheet.animate !== "function") return

    // Only move the two painted layers. The form lays out once at its final size.
    const footer = sheet.querySelector<HTMLElement>(
      ".quest-create-card__footer, .restore-schedule-dialog__footer",
    )
    const sheetShift = before.top - sheet.getBoundingClientRect().top
    const footerShift =
      footer && before.footerTop !== undefined
        ? before.footerTop - footer.getBoundingClientRect().top - sheetShift
        : 0
    function slide(element: HTMLElement, offset: number) {
      if (Math.abs(offset) < 1) return
      return element.animate(
        [
          { transform: `translate3d(0, ${offset}px, 0)` },
          { transform: "translate3d(0, 0, 0)" },
        ],
        { duration: growMs, easing: growEase },
      )
    }
    const rise = slide(sheet, sheetShift)
    const pin = footer && slide(footer, footerShift)
    return () => {
      rise?.cancel()
      pin?.cancel()
    }
  }, [step])

  // The steps follow what is done in the form, read as events bubble up:
  // on New task (step 1), a typed title brings When; choosing a day brings
  // the rest on both New and Edit sheets.
  function onInput(event: FormEvent<HTMLDivElement>) {
    const target = event.target as HTMLInputElement
    if (target.name !== "title") return
    const filled = target.value.trim().length > 0
    setHasTitle(filled)
    window.clearTimeout(titleTimer.current)
    if (filled && (step === 1 || (prefilled && step === 2))) {
      const next = step === 1 ? 2 : 3
      titleTimer.current = window.setTimeout(() => advance(next), titlePauseMs)
    }
  }

  function onClick(event: MouseEvent<HTMLDivElement>) {
    const target = event.target as HTMLElement
    if (target.closest(".quest-when__days button")) advance(3)
    const summary = target.closest(".quest-fields__advanced > summary")
    if (summary) revealOpened(event.currentTarget, summary.parentElement)
  }

  /** Opening More options brings its rows into view above the pinned
   * Create, instead of leaving them below the fold. */
  function revealOpened(body: HTMLElement, details: HTMLElement | null) {
    window.requestAnimationFrame(() => {
      if (!(details instanceof HTMLDetailsElement) || !details.open) return
      const footer = body.querySelector(
        ".quest-create-card__footer, .restore-schedule-dialog__footer",
      )
      const limit =
        (footer
          ? footer.getBoundingClientRect().top
          : body.getBoundingClientRect().bottom) - 8
      const overflow = details.getBoundingClientRect().bottom - limit
      if (overflow <= 0 || typeof body.scrollTo !== "function") return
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
