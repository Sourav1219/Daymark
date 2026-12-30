import { todayTaskElementId } from "@/features/quests/domain/quest-links"
import {
  cardFace,
  foldDuration,
  foldPaper,
  motionEnabled,
} from "./task-paper-motion"
import styles from "./task-trash-notice.module.css"

const landing = 1200
const ease = "cubic-bezier(.22,.72,.25,1)"

function flight(source: DOMRect, target: DOMRect) {
  const dx = source.left + source.width / 2 - target.left - target.width / 2
  const dy = source.top + source.height / 2 - target.top - target.height / 2
  // The paper comes to rest over the slot while the two sides open.
  return Array.from({ length: 41 }, (_, index) => {
    const ms = (landing * index) / 40
    const progress = (start: number, end: number) =>
      Math.min(1, Math.max(0, (ms - start) / (end - start)))
    const t = progress(108, 814)
    const remaining = (1 - t) ** 2.15
    const bend = Math.sin(Math.PI * remaining)
    const lift = 1 - (1 - progress(110, 526)) ** 3
    const settle = 1 - progress(686, landing)
    const x = dx * remaining - 32 * bend
    const y = dy * remaining - 34 * bend - 6 * lift * settle
    const tilt = 1.5 * remaining - 5 * bend - 1.5 * lift * settle
    const scale = 0.33 + 0.67 * lift + 0.045 * bend - 0.07 * settle
    return {
      opacity: progress(88, 196),
      transform: `translate(${x}px, ${y}px) rotate(${tilt}deg) scale(${scale})`,
    }
  })
}

function openSlot(
  card: HTMLElement,
  row: HTMLElement,
  list: HTMLElement,
  bottom: number,
  animations: Animation[],
) {
  const gap = parseFloat(getComputedStyle(list).rowGap) || 0
  const distance = row.offsetHeight + gap
  for (
    let next = row.nextElementSibling;
    next;
    next = next.nextElementSibling
  ) {
    if (next.getBoundingClientRect().top > bottom + distance) break
    animations.push(
      next.animate([{ translate: `0 -${distance}px` }, { translate: "0 0" }], {
        delay: 375,
        duration: 440,
        fill: "backwards",
        easing: ease,
      }),
    )
  }
  for (const part of row.querySelectorAll(
    ".today-timeline__time, .today-timeline__node",
  )) {
    animations.push(
      part.animate(
        [
          { opacity: 0, transform: "translateX(-5px)" },
          { opacity: 1, transform: "none" },
        ],
        {
          delay: 830,
          duration: 260,
          fill: "backwards",
          easing: ease,
        },
      ),
    )
  }
  animations.push(
    card.animate(
      [
        { opacity: 0, pointerEvents: "none" },
        { opacity: 0, pointerEvents: "none" },
      ],
      { duration: landing },
    ),
  )
}

function settleCard(card: HTMLElement, row: HTMLElement, main: HTMLElement) {
  card.animate(
    [
      { boxShadow: "0 0 0 0 #548fff00" },
      {
        boxShadow: "0 0 0 2.5px #548fff12,0 4px 13px #3d77f918",
        borderColor: "#86adfa",
        offset: 0.2,
      },
      { boxShadow: "0 0 0 0 #548fff00" },
    ],
    { duration: 760, easing: "ease-in-out" },
  )
  row
    .querySelector(".today-timeline__node")
    ?.animate(
      [
        { boxShadow: "0 0 0 0 #427bff66" },
        { boxShadow: "0 0 0 9px #427bff00" },
      ],
      { duration: 490, easing: "ease-out" },
    )
  main
    .querySelector(
      '.today-status-tab[data-bucket="active"] .today-status-tab__count',
    )
    ?.animate([{ scale: 1 }, { scale: 1.12 }, { scale: 1 }], {
      duration: 290,
      easing: "ease-in-out",
    })
}

// Home can mount before or after the save resolves. Watch only this navigation,
// and never hold up the server action or the next user interaction.
export function restoreToHomeMotion(
  id: string,
  source: DOMRect,
  onLand: () => void,
) {
  const main = document.getElementById("main-content")
  const frame = document.getElementById("app-device-viewport")
  if (!main || !frame || !source.width || !motionEnabled() || document.hidden) {
    onLand()
    return
  }

  const events = new AbortController()
  const observer = new MutationObserver(tryLocate)
  let layout: ResizeObserver | undefined
  const animations: Animation[] = []
  const paper = document.createElement("div")
  const timeout = window.setTimeout(finish, 2200)

  function finish() {
    if (events.signal.aborted) return
    events.abort()
    observer.disconnect()
    layout?.disconnect()
    window.clearTimeout(timeout)
    animations.forEach((animation) => animation.cancel())
    paper.remove()
    onLand()
  }

  function tryLocate() {
    if (events.signal.aborted) return
    // A missing browser animation API must not turn a saved restore into
    // a failed one, or leave the real card hidden behind a partial fold.
    try {
      locate()
    } catch {
      finish()
    }
  }

  function locate() {
    const card = document.getElementById(todayTaskElementId(id))
    const row = card?.closest<HTMLElement>(".today-timeline__row")
    if (
      !card ||
      !row?.offsetHeight ||
      !row.parentElement ||
      !main ||
      !frame ||
      !main.contains(row)
    )
      return
    observer.disconnect()
    window.clearTimeout(timeout)
    for (const animation of row.getAnimations()) {
      if ("animationName" in animation && animation.animationName === "td-rise")
        animation.cancel()
    }

    const view = main.getBoundingClientRect()
    const controls = main
      .querySelector(".today-controls")
      ?.getBoundingClientRect()
    const top = view.top + (controls?.height ?? 0) + 12
    const bottom =
      (frame.querySelector(".tab-new__button")?.getBoundingClientRect().top ??
        view.bottom) - 64
    const rect = row.getBoundingClientRect()
    if (rect.top < top || rect.bottom > bottom) {
      main.scrollTo({
        top: main.scrollTop + (rect.top + rect.bottom - top - bottom) / 2,
        behavior: "instant",
      })
    }
    const target = card.getBoundingClientRect()
    if (
      !target.width ||
      !target.height ||
      target.bottom <= view.top ||
      target.top >= view.bottom
    ) {
      finish()
      return
    }

    // The daily streak panel can arrive mid-flight. Keep the destination
    // still and clear of the confirmation, even when the list grows above it.
    const page = row.closest(".today-page")
    if (page && typeof ResizeObserver !== "undefined") {
      layout = new ResizeObserver(() => {
        if (!card.isConnected) return finish()
        const delta = card.getBoundingClientRect().top - target.top
        if (Math.abs(delta) >= 1) {
          main.scrollBy({ top: delta, behavior: "instant" })
        }
      })
      layout.observe(page)
    }
    const base = row.getBoundingClientRect()
    paper.className = `${styles.paper} ${styles.returning}`
    paper.inert = true
    paper.setAttribute("aria-hidden", "true")
    Object.assign(paper.style, {
      top: target.top - base.top + "px",
      left: target.left - base.left + "px",
      width: target.width + "px",
      height: target.height + "px",
    })
    const face = cardFace(card)
    row.append(paper)
    animations.push(
      ...foldPaper(paper, face, {
        reverse: true,
        delay: landing - foldDuration,
      }),
    )
    const travel = paper.animate(flight(source, target), { duration: landing })
    animations.push(travel)
    travel.oncancel = finish
    travel.onfinish = () => {
      finish()
      if (!card.isConnected) return
      settleCard(card, row, main)
    }

    openSlot(card, row, row.parentElement, view.bottom, animations)
  }

  for (const event of [
    "pointerdown",
    "wheel",
    "keydown",
    "resize",
    "pagehide",
    "visibilitychange",
  ]) {
    window.addEventListener(event, finish, {
      passive: true,
      signal: events.signal,
    })
  }
  observer.observe(main, { childList: true, subtree: true })
  tryLocate()
}
