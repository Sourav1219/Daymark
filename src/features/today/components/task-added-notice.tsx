"use client"

import { useEffect, useLayoutEffect, useRef } from "react"
import { PawPrint } from "lucide-react"
import { useRouter } from "next/navigation"
import { createPortal } from "react-dom"
import { CompanionFigure } from "@/features/authentication/ui/welcome/companion-figure"
import type { CreatedQuest } from "@/features/quests/components/quest-create-form"
import { formatTaskTypeLabel } from "@/features/quests/domain/classification"
import {
  questHomeHref,
  todayTaskElementId,
} from "@/features/quests/domain/quest-links"
import styles from "./task-added-notice.module.css"

export type SavedTask = CreatedQuest & { origin: DOMRectReadOnly }

export type AddedTask = SavedTask & {
  change?: "updated"
  phase: "waiting" | "landed" | "notice"
}

// Measure the untransformed card at rest. The animated layers inside it
// can then fly between the submit button and the real row without reflow.
function setEndpoint(
  stage: HTMLElement,
  name: "from" | "to",
  rect: DOMRectReadOnly,
  marker?: DOMRectReadOnly,
) {
  const base = stage.getBoundingClientRect()
  if (!base.width || !base.height) return
  const dx = rect.left - base.left + (rect.width - base.width) / 2
  const dy = rect.top - base.top + (rect.height - base.height) / 2
  stage.style.setProperty(`--${name}-x`, `${dx}px`)
  stage.style.setProperty(`--${name}-y`, `${dy}px`)
  stage.style.setProperty(`--${name}-w`, String(rect.width / base.width))
  stage.style.setProperty(`--${name}-h`, String(rect.height / base.height))
  // The seal travels independently of the shrinking card. Measure the
  // timeline dot in the same layout pass as the card, even on long lists.
  if (marker) {
    stage.style.setProperty(
      "--dot-x",
      `${marker.left + marker.width / 2 - base.left - base.width / 2}px`,
    )
    stage.style.setProperty(
      "--dot-y",
      `${marker.top + marker.height / 2 - base.top}px`,
    )
  }
}

export function TaskAddedNotice({
  task,
  onReveal,
  onDismiss,
  sheetOpen,
}: {
  task: AddedTask
  onReveal: (id: string, found: boolean) => void
  onDismiss: () => void
  sheetOpen: boolean
}) {
  const router = useRouter()
  const updated = task.change === "updated"
  const requested = useRef(false)
  const stage = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (stage.current) setEndpoint(stage.current, "from", task.origin)
  }, [task.origin])

  useEffect(() => {
    // Don't obscure a subsequent action or chase the row if the user scrolls.
    const events = ["pointerdown", "wheel", "keydown"] as const
    for (const event of events)
      window.addEventListener(event, onDismiss, { passive: true })
    return () => {
      for (const event of events) window.removeEventListener(event, onDismiss)
    }
  }, [onDismiss])

  useEffect(() => {
    if (task.phase !== "waiting" || sheetOpen) return
    const reduced = window.matchMedia?.(
      "(prefers-reduced-motion: reduce)",
    ).matches
    const main = document.getElementById("main-content")
    let frame = 0
    let timeout = 0
    let observer: MutationObserver | undefined
    let ready = false
    let held = false

    function deliver() {
      if (!held || !ready) return
      window.clearTimeout(timeout)
      observer?.disconnect()
      const card = document.getElementById(todayTaskElementId(task.id))
      const target = card?.getBoundingClientRect()
      const node = stage.current
      const bounds = main?.getBoundingClientRect()
      if (
        node &&
        target &&
        bounds &&
        target.height &&
        target.top >= bounds.top &&
        target.bottom <= bounds.bottom
      ) {
        const marker = card
          ?.closest(".today-timeline__row")
          ?.querySelector(".today-timeline__node")
          ?.getBoundingClientRect()
        setEndpoint(node, "to", target, marker)
        onReveal(task.id, true)
      } else {
        onReveal(task.id, false)
      }
    }

    function locate() {
      // Edits can move a task to a different day. Keep the reader on the
      // current day and let deliver() land only if the row is visible.
      if (updated || !main || window.location.pathname !== "/today") {
        ready = true
        deliver()
        return
      }
      const card = document.getElementById(todayTaskElementId(task.id))
      const row = card?.closest<HTMLElement>(".today-timeline__row")
      if (!row?.offsetHeight) {
        // A different day, filter or page can hide the new task.
        if (!requested.current) {
          requested.current = true
          router.replace(questHomeHref(task.id, task.date), { scroll: false })
        }
        if (!observer) {
          observer = new MutationObserver(locate)
          observer.observe(main, { childList: true, subtree: true })
        }
        return
      }
      observer?.disconnect()
      const bounds = main.getBoundingClientRect()
      const controls = main
        .querySelector(".today-controls")
        ?.getBoundingClientRect()
      const top = bounds.top + (controls?.height ?? 0) + 12
      const bottom =
        (document.querySelector(".tab-new__button")?.getBoundingClientRect()
          .top ?? bounds.bottom) - 10
      const rect = row.getBoundingClientRect()
      if (rect.top < top || rect.bottom > bottom) {
        // The veil is already up. Position the list behind it in one step.
        const center = (rect.top + rect.bottom - top - bottom) / 2
        main.scrollTo({ top: main.scrollTop + center, behavior: "instant" })
      }
      ready = true
      frame = requestAnimationFrame(deliver)
    }

    // Start the reveal immediately. Wait for both the fox and the destination
    // before releasing the card. A slow route must never trap the overlay.
    locate()
    const hold = window.setTimeout(
      () => {
        held = true
        deliver()
      },
      reduced ? 0 : 1440,
    )
    timeout = window.setTimeout(() => onReveal(task.id, false), 3300)
    return () => {
      window.clearTimeout(hold)
      window.clearTimeout(timeout)
      cancelAnimationFrame(frame)
      observer?.disconnect()
    }
  }, [task, updated, onReveal, router, sheetOpen])

  return createPortal(
    <div className={styles.delivery} data-delivery={task.phase}>
      <span role="status" className="sr-only">
        {!sheetOpen && `“${task.title}” ${updated ? "updated" : "added"}`}
      </span>
      <div aria-hidden="true" ref={stage} className={styles.stage}>
        <div className={styles.flight}>
          <div className={styles.lift}>
            <span className={styles.mask} data-task-fox="">
              <span className={styles.fox}>
                <CompanionFigure reacting peeking />
              </span>
            </span>
            <div className={styles.surface}>
              <div className={styles.copy}>
                <strong>{task.title}</strong>
                <span data-type={task.taskType}>
                  {formatTaskTypeLabel(task)}
                </span>
              </div>
              <i className={styles.ring} />
            </div>
            <span className={styles.button}>
              {updated ? "Save changes" : "Create Task"}
            </span>
            <span className={styles.paws}>
              <span className={styles.paw} />
            </span>
            <span className={styles.stars}>
              <i />
              <i />
              <i />
              <i />
            </span>
          </div>
        </div>
        <span className={styles.stamp}>
          <span className={styles.seal}>
            <PawPrint size="60%" fill="currentColor" strokeWidth={1.4} />
          </span>
        </span>
        <span className={styles.caption}>
          {updated ? "Task updated" : "Task added"}
        </span>
      </div>
    </div>,
    document.getElementById("app-device-viewport") ?? document.body,
  )
}
