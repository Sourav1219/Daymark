"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Check, Undo2 } from "lucide-react"
import { todayTaskElementId } from "@/features/quests/domain/quest-links"
import type { DeletedTaskNotice } from "@/features/quests/components/task-deleted-popup"
import styles from "./task-trash-notice.module.css"

export type TodayDeletion = DeletedTaskNotice & {
  fold?: ReturnType<typeof captureFold>
  restore?: () => Promise<boolean>
}

function motionEnabled() {
  return (
    typeof Element.prototype.animate === "function" &&
    !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  )
}

export function captureFold(
  card: HTMLElement | null,
  action: HTMLElement | null,
) {
  if (!card || !action || !motionEnabled()) return
  const rect = card.getBoundingClientRect()
  const bin = action.getBoundingClientRect()
  if (!rect.width || !bin.width) return

  closeTimelineGap(card)
  return { rect, bin, face: cardFace(card) }
}

// Near the bottom of a scrolled list, removing a row clamps scrollTop.
// Ease that clamp while the following rows move up behind the folded slip.
function closeTimelineGap(card: HTMLElement) {
  const row = card.closest(".today-timeline__row")
  const page = card.closest(".today-page")
  if (!page || !row?.parentElement) return
  const height = page.getBoundingClientRect().height
  const gap =
    row.getBoundingClientRect().height +
    (parseFloat(getComputedStyle(row.parentElement).rowGap) || 0)
  const timing: KeyframeAnimationOptions = {
    duration: 440,
    delay: 380,
    fill: "backwards",
    easing: ease,
  }
  const bottom =
    document.getElementById("main-content")?.getBoundingClientRect().bottom ??
    window.innerHeight
  const following: Element[] = []
  for (
    let node = row.nextElementSibling;
    node && node.getBoundingClientRect().top < bottom + gap;
    node = node.nextElementSibling
  ) {
    following.push(node)
  }
  if (row.parentElement.childElementCount > 1) {
    row.parentElement.animate(
      [{ paddingBottom: gap + "px" }, { paddingBottom: "0px" }],
      timing,
    )
  } else {
    page.animate(
      [{ minHeight: height + "px" }, { minHeight: height - gap + "px" }],
      timing,
    )
  }
  for (const node of following) {
    node.animate([{ translate: `0 ${gap}px` }, { translate: "0 0" }], timing)
  }
}

function cardFace(card: HTMLElement) {
  const face = card.cloneNode(true) as HTMLElement
  face.removeAttribute("id")
  face.removeAttribute("aria-label")
  face.removeAttribute("style")
  face.querySelector(".today-card__back")?.remove()
  face.querySelectorAll("[id]").forEach((node) => node.removeAttribute("id"))
  face.inert = true
  face.querySelector(".today-card__time")?.remove()
  if (!face.querySelector(".today-card__date, .today-card__steps")) {
    face.querySelector(".today-card__meta")?.remove()
  }
  const style = getComputedStyle(card)
  face.style.background = style.background
  face.style.borderColor = style.borderColor
  return face
}

const ease = "cubic-bezier(.22,.72,.25,1)"
const foldDuration = 570
const flightDuration = 420
const landing = foldDuration + flightDuration
const settle = 490
const intro = landing + settle
const hold = 8000

// Close the checkbox side first and leave the title readable until the
// second crease turns. Undo plays the same hinges and lift in reverse.
const foldLift = [
  {
    transform: "translate(0,0) rotate(0deg) scale(1)",
    offset: 0,
    easing: "ease-in-out",
  },
  {
    transform: "translate(0,-5px) rotate(-1.5deg) scale(.93)",
    offset: 0.37,
    easing: "cubic-bezier(.38,0,.32,1)",
  },
  { transform: "translate(0,-10px) rotate(-7deg) scale(.51)", offset: 1 },
]
const stagger = 194

function foldPaper(paper: HTMLElement, face: HTMLElement, reverse = false) {
  const direction = reverse ? "reverse" : "normal"
  const animations: Animation[] = []
  for (const index of [-1, 0, 1]) {
    const panel = document.createElement("div")
    panel.className = styles.panel!
    panel.style.left = ((index + 1) * 100) / 3 + "%"
    const front = document.createElement("div")
    front.className = styles.front!
    const slice = face.cloneNode(true) as HTMLElement
    slice.style.left = -(index + 1) * 100 + "%"
    front.append(slice)
    panel.append(front)
    paper.append(panel)
    // Fade the ink across all slices together so letters don't split
    // across the crease when the paper rotates.
    const ink = slice.querySelector(".today-card__flipper")
    if (ink)
      animations.push(
        ink.animate(
          [
            { opacity: 1 },
            { opacity: 1, offset: 0.2 },
            { opacity: 0, offset: 0.48 },
            { opacity: 0 },
          ],
          { duration: foldDuration, fill: "both", direction },
        ),
      )
    if (!index) continue
    panel.style.transformOrigin = index < 0 ? "right" : "left"
    const delay = index < 0 ? stagger : 0
    const duration = foldDuration - stagger
    animations.push(
      panel.animate(
        [
          { transform: "rotateY(0deg)" },
          { transform: "rotateY(" + -index * 179.8 + "deg)" },
        ],
        {
          duration,
          delay: reverse ? stagger - delay : delay,
          easing: "cubic-bezier(.38,.02,.29,1)",
          fill: "both",
          direction,
        },
      ),
    )
  }
  return animations
}

export function unfoldRestoredTask(card: HTMLElement) {
  if (!motionEnabled() || !card.parentElement) return
  const paper = document.createElement("div")
  paper.className = styles.paper!
  paper.setAttribute("aria-hidden", "true")
  paper.inert = true
  card.parentElement.append(paper)
  const animations = foldPaper(paper, cardFace(card), true)
  animations.push(
    paper.animate(foldLift, { duration: foldDuration, direction: "reverse" }),
    paper.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 100,
      easing: "ease-out",
    }),
  )
  // The shell stays in place while the paper unfolds. Only its halo fades.
  const halo = document.createElement("div")
  halo.className = styles.halo!
  halo.setAttribute("aria-hidden", "true")
  card.parentElement.append(halo)
  const glow = halo.animate(
    [
      { opacity: 0 },
      { opacity: 1, offset: 0.23 },
      { opacity: 0.85, offset: 0.53 },
      { opacity: 0 },
    ],
    { delay: foldDuration - 70, duration: 1350, fill: "both" },
  )
  glow.onfinish = glow.oncancel = () => halo.remove()
  const hidden = card.animate([{ opacity: 0 }, { opacity: 0 }], {
    duration: foldDuration,
  })
  const finish = () => {
    animations.forEach((animation) => animation.cancel())
    paper.remove()
  }
  hidden.onfinish = hidden.oncancel = finish
}

export function TaskTrashNotice({
  task,
  onDismiss,
}: {
  task: TodayDeletion
  onDismiss: (task: TodayDeletion) => void
}) {
  const [phase, setPhase] = useState<"deleted" | "pending" | "restored">(
    "deleted",
  )
  const restored = phase === "restored"
  async function undo() {
    if (phase !== "deleted" || !task.restore) return
    setPhase("pending")
    if (await task.restore()) setPhase("restored")
    else onDismiss(task)
  }

  const paperRef = useRef<HTMLDivElement>(null)
  const binRef = useRef<HTMLDivElement>(null)
  const toastRef = useRef<HTMLDivElement>(null)
  const animated = !!task.fold
  const dockRef = useRef<HTMLDivElement>(null)

  // Use the space below the card when possible, otherwise sit just above it.
  useLayoutEffect(() => {
    const dock = dockRef.current
    if (!restored || !dock) return
    const bounds = dock.getBoundingClientRect()
    const center = bounds.top + bounds.height / 2
    const half =
      parseFloat(getComputedStyle(document.documentElement).fontSize) * 1.625
    const limit =
      (document.querySelector(".tab-new__button")?.getBoundingClientRect()
        .top ?? bounds.bottom + 12) -
      half -
      6
    function place() {
      const card = document.getElementById(todayTaskElementId(task.id))
      if (!card || !dock) return
      const rect =
        card.parentElement?.getBoundingClientRect() ??
        card.getBoundingClientRect()
      // Use the row's final position, not its animated entry offset.
      const row = card.closest(".today-timeline__row")
      const transform = row && getComputedStyle(row).transform
      const rise =
        transform && transform !== "none"
          ? new DOMMatrixReadOnly(transform).m42
          : 0
      const above = rect.top - rise - half - 8
      const below = rect.bottom - rise + half + 6
      let y = center
      if (center > above && center < below) {
        y = below <= limit ? below : above
      }
      dock.style.setProperty("--pill-shift", y - center + "px")
    }
    place()
    // A refreshed list can land one render after the server acknowledges Undo.
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(place)
    const list =
      document.querySelector(".home-task-lists") ??
      document.querySelector(".today-page")
    if (list) observer.observe(list)
    return () => observer.disconnect()
  }, [restored, task.id])

  useLayoutEffect(() => {
    const paper = paperRef.current
    const icon = binRef.current
    const toast = toastRef.current
    if (!task.fold || !paper || !icon || !toast || !motionEnabled()) return
    const { rect, bin, face } = task.fold
    const stage = paper.parentElement!.getBoundingClientRect()
    const target = icon.getBoundingClientRect()
    const x = bin.left + bin.width / 2
    const y = bin.top + bin.height / 2
    const dx = x - rect.left - rect.width / 2
    const dy = y - rect.top - rect.height / 2
    const start = `translate(${x - target.left - target.width / 2}px,${y - target.top - target.height / 2}px)`
    const arc = Math.min(58, Math.max(10, rect.top - stage.top + 4))
    Object.assign(paper.style, {
      left: rect.left - stage.left + "px",
      top: rect.top - stage.top + "px",
      width: rect.width + "px",
      height: rect.height + "px",
    })
    const animations = foldPaper(paper, face)
    // Sample a parabola once, then let the compositor run the entire flight.
    const flight = Array.from({ length: 21 }, (_, i) => {
      const t = i / 20
      const tx = dx * t * (1.6 - 0.6 * t)
      const ty = dy * t - 10 * (1 - t) - 4 * arc * t * (1 - t)
      const tilt = -7 * (1 - t) + 15 * Math.sin(Math.PI * t)
      return {
        offset: (foldDuration + t * flightDuration) / landing,
        transform: `translate(${tx}px,${ty}px) rotate(${tilt}deg) scale(${0.51 - 0.42 * t * t})`,
        opacity: Math.min(1, (1 - t) * 6),
      }
    })
    const travel = paper.animate(
      [
        ...foldLift.slice(0, -1).map((frame) => ({
          ...frame,
          offset: (frame.offset * foldDuration) / landing,
          opacity: 1,
        })),
        ...flight,
      ],
      { duration: landing, fill: "forwards" },
    )
    travel.onfinish = () => paper.replaceChildren()
    animations.push(
      travel,
      icon.animate(
        [
          { transform: start + " scale(1.08)" },
          { transform: start + " scale(.95)", offset: 0.25 },
          { transform: start + " scale(1.23)", offset: 0.77 },
          { transform: start + " scale(1.04)" },
        ],
        { duration: landing, fill: "backwards" },
      ),
      icon
        .querySelector("path:last-child")!
        .animate(
          [
            { transform: "rotate(0)" },
            { transform: "rotate(-42deg)", offset: 0.44 },
            { transform: "rotate(-36deg)", offset: 0.82 },
            { transform: "rotate(0)" },
          ],
          { delay: 450, duration: 590, easing: "ease-in-out" },
        ),
      icon.animate(
        [{ transform: start + " scale(1.04)" }, { transform: "none" }],
        { duration: settle, delay: landing, easing: ease },
      ),
      toast.animate(
        [
          { opacity: 0, transform: "translateY(14px) scale(.96)" },
          { opacity: 1, transform: "none" },
        ],
        {
          delay: landing + 130,
          duration: 360,
          easing: ease,
          fill: "backwards",
        },
      ),
    )
    return () => {
      animations.forEach((animation) => animation.cancel())
      paper.replaceChildren()
    }
  }, [task])

  useEffect(() => {
    if (phase === "pending") return
    const duration = restored ? 2250 : hold + (animated ? intro : 0)
    const exit = motionEnabled()
      ? dockRef.current?.animate(
          [
            { opacity: 1, transform: "none" },
            { opacity: 0, transform: "translateY(10px) scale(.98)" },
          ],
          {
            delay: duration - 210,
            duration: 210,
            easing: "ease-in",
            fill: "forwards",
          },
        )
      : undefined
    const timeout = window.setTimeout(() => onDismiss(task), duration)
    function escape(event: KeyboardEvent) {
      if (event.key === "Escape") onDismiss(task)
    }
    window.addEventListener("keydown", escape)
    return () => {
      exit?.cancel()
      window.clearTimeout(timeout)
      window.removeEventListener("keydown", escape)
    }
  }, [onDismiss, animated, phase, restored, task])

  return createPortal(
    <div className={styles.stage} data-fold={animated}>
      <div
        aria-hidden="true"
        className={`today-page ${styles.paper}`}
        ref={paperRef}
        inert
      />
      <div className={styles.dock} ref={dockRef} data-phase={phase}>
        <div className={styles.toast} ref={toastRef} aria-hidden={restored}>
          <div
            role="status"
            aria-label="Moved to Trash"
            className={styles.copy}
          >
            <div>
              <strong>{task.title}</strong> moved to Trash
            </div>
            <small>Restore by the end of today.</small>
          </div>
          <button type="button" disabled={phase !== "deleted"} onClick={undo}>
            <Undo2 aria-hidden="true" size={16} />
            {phase === "pending" ? "Restoring…" : "Undo"}
          </button>
        </div>
        <div className={styles.bin} ref={binRef} aria-hidden="true">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="M5 6l1 13q.1 2 2 2h8q1.9 0 2-2l1-13M10 10v7M14 10v7" />
            <path d="M3 6h18M9 6V4q0-1.5 1.5-1.5h3Q15 2.5 15 4v2" />
          </svg>
          <svg viewBox="0 0 48 48">
            <circle
              cx="24"
              cy="24"
              r="23"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              pathLength="1"
            />
          </svg>
        </div>
        {restored && (
          <div
            role="status"
            aria-label="Task restored"
            className={styles.confirmation}
          >
            <span aria-hidden="true">
              <Check size={17} strokeWidth={3} />
            </span>
            <strong>Task restored</strong>
          </div>
        )}
      </div>
    </div>,
    document.getElementById("app-device-viewport") ?? document.body,
  )
}
