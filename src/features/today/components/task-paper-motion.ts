import styles from "./task-trash-notice.module.css"

export function motionEnabled() {
  return (
    typeof Element.prototype.animate === "function" &&
    !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  )
}

export function cardFace(card: HTMLElement) {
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

export const foldDuration = 570
const stagger = 194

export function foldPaper(
  paper: HTMLElement,
  face: HTMLElement,
  { reverse = false, delay: start = 0 } = {},
) {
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
          { duration: foldDuration, delay: start, fill: "both", direction },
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
          delay: start + (reverse ? stagger - delay : delay),
          easing: "cubic-bezier(.38,.02,.29,1)",
          fill: "both",
          direction,
        },
      ),
    )
  }
  return animations
}
