// The check and gold sweep start immediately. Only a confirmed completion
// shrinks the card and advances the list. A slow save holds the checked card.
const shimmerMs = 320
const shrinkMs = 230
const flightMs = 450
const landingMs = shrinkMs + flightMs
const returnDelayMs = 100
const returnLandingMs = returnDelayMs + flightMs
const sparkSize = 28
const ease = "cubic-bezier(.22,.72,.25,1)"

function ringTarget(page: HTMLElement) {
  const ring = page.querySelector<SVGSVGElement>(".today-summary__ring")
  const arc = ring?.querySelector<SVGCircleElement>(".today-summary__ring-arc")
  const main = page.closest("main")
  if (!ring || !arc || !main) return

  const bounds = ring.getBoundingClientRect()
  const viewport = main.getBoundingClientRect()
  if (
    !bounds.width ||
    bounds.top < Math.max(viewport.top, 0) ||
    bounds.bottom > Math.min(viewport.bottom, window.innerHeight)
  )
    return

  // Follow the end of the actual SVG stroke, including its -90° rotation.
  const matrix = arc.getScreenCTM()
  if (!matrix) return
  const offset = parseFloat(getComputedStyle(arc).strokeDashoffset)
  const point = arc.getPointAtLength(arc.getTotalLength() - offset)
  return { ring, point: point.matrixTransform(matrix) }
}

function glide(
  page: HTMLElement,
  card: DOMRect,
  target: NonNullable<ReturnType<typeof ringTarget>>,
  direction: "complete" | "undo",
) {
  const returning = direction === "undo"
  const origin = page.getBoundingClientRect()
  const x = card.left + card.width / 2
  const y = card.top + card.height / 2
  const dx = target.point.x - x
  const dy = target.point.y - y
  const path = Array.from({ length: 21 }, (_, i) => {
    const t = i / 20
    const bend = Math.sin(t * Math.PI)
    return {
      opacity: t === 0 || t === 1 ? 0 : 1,
      transform: `translate(${dx * t - 34 * bend}px,${dy * t + 32 * bend}px) scale(${1 - 0.73 * t})`,
      backgroundColor: `hsl(221 100% ${61 + 39 * t}%)`,
    }
  })

  // Position the trail in the scrolling page, outside the clipped swipe shell.
  for (let i = 0; i < 6; i++) {
    const spark = document.createElement("span")
    spark.className = "today-completion-spark"
    spark.setAttribute("aria-hidden", "true")
    spark.style.left = x - origin.left + "px"
    spark.style.top = y - origin.top + "px"
    spark.style.setProperty("--spark-size", (i ? 8 - i : sparkSize) + "px")
    page.append(spark)
    const motion = spark.animate(path, {
      delay: (returning ? returnDelayMs : shrinkMs) + i * 18,
      direction: returning ? "reverse" : "normal",
      duration: flightMs,
      easing: "ease-in-out",
    })
    motion.onfinish = motion.oncancel = () => spark.remove()
  }
  if (returning) {
    target.ring.animate([{ scale: 1 }, { scale: 0.945 }, { scale: 1 }], {
      duration: 230,
      easing: "ease-in-out",
    })
    return
  }
  target.ring.animate(
    [
      { transform: "scale(1)", filter: "none" },
      {
        transform: "scale(1.09)",
        filter: "drop-shadow(0 0 7px #ffdc73)",
        offset: 0.42,
      },
      { transform: "scale(.98)", offset: 0.78 },
      { transform: "scale(1)", filter: "none" },
    ],
    { delay: landingMs, duration: 435, easing: "ease-in-out" },
  )
}

export async function finishCompletionMotion(
  card: HTMLElement | null,
  tappedAt: number,
) {
  if (
    !card?.animate ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  )
    return
  const remaining = shimmerMs - (performance.now() - tappedAt)
  if (remaining > 0)
    await new Promise((resolve) => setTimeout(resolve, remaining))
  if (!card.isConnected || document.hidden) return
  const page = card.closest<HTMLElement>(".today-page")
  const row = card.closest<HTMLElement>(".today-timeline__row")
  const list = row?.parentElement
  if (!page || !row || !list) return
  const bounds = card.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  const target = ringTarget(page)
  const duration = target ? landingMs : 240
  const gap = parseFloat(getComputedStyle(list).rowGap) || 0
  const distance = row.getBoundingClientRect().height + gap
  const shrink = target
    ? `scale(${sparkSize / bounds.width},${sparkSize / bounds.height})`
    : "translateY(-9px) scale(.92,.58)"
  card
    .querySelector(".today-card__flipper")
    ?.animate([{ opacity: 1 }, { opacity: 0 }], {
      duration: 140,
      fill: "forwards",
    })
  card.animate(
    [
      { transform: "none", opacity: 1 },
      {
        transform: shrink,
        borderRadius: "50%",
        background: target ? "#3978fa" : "#fff3ce",
        opacity: target ? 1 : 0,
      },
    ],
    { duration: shrinkMs, easing: "ease-in-out", fill: "forwards" },
  )
  if (target) glide(page, bounds, target, "complete")
  row.animate([{ opacity: 1 }, { opacity: 0 }], {
    delay: target ? shrinkMs : 95,
    duration: target ? 16 : 115,
    fill: "forwards",
  })
  row.animate([{ marginBottom: "0px" }, { marginBottom: -distance + "px" }], {
    delay: target ? 180 : 60,
    duration: target ? 400 : 180,
    easing: ease,
    fill: "forwards",
  })
  await new Promise((resolve) => setTimeout(resolve, duration))
}

export function returnCompletedTask(card: HTMLElement) {
  if (
    !card.animate ||
    document.hidden ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  )
    return

  const page = card.closest<HTMLElement>(".today-page")
  const row = card.closest<HTMLElement>(".today-timeline__row")
  const list = row?.parentElement
  if (!page || !row || !list) return

  // Measure the final slot, without the normal staggered row entrance.
  for (const animation of row.getAnimations()) {
    if ("animationName" in animation && animation.animationName === "td-rise") {
      animation.cancel()
    }
  }
  const bounds = card.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  const target = ringTarget(page)
  const delay = target ? returnLandingMs - 50 : 90
  const gap = parseFloat(getComputedStyle(list).rowGap) || 0
  const distance = row.getBoundingClientRect().height + gap
  row.animate([{ marginBottom: -distance + "px" }, { marginBottom: "0px" }], {
    delay: target ? 135 : 0,
    duration: target ? 400 : 335,
    easing: ease,
    fill: "backwards",
  })
  for (const part of row.querySelectorAll(
    ".today-timeline__time, .today-timeline__node",
  )) {
    part.animate([{ opacity: 0 }, { opacity: 1 }], {
      delay,
      duration: 240,
      fill: "backwards",
    })
  }

  if (target) {
    glide(page, bounds, target, "undo")
    card
      .querySelector(".today-card__flipper")
      ?.animate([{ opacity: 0 }, { opacity: 1 }], {
        delay: delay + 85,
        duration: 165,
        fill: "backwards",
      })
    // Briefly show the old tick as the card opens, without changing its state.
    card.querySelector(".today-card__check svg")?.animate(
      [
        {
          color: "white",
          backgroundColor: "var(--td-green)",
          borderRadius: "50%",
          boxShadow: "0 0 0 .4rem var(--td-green)",
          transform: "scale(1)",
        },
        { transform: "scale(.55)", opacity: 0 },
      ],
      { delay: delay + 170, duration: 115, fill: "backwards" },
    )
  }
  card.animate(
    [
      {
        opacity: 0,
        pointerEvents: "none",
        transform: target
          ? `scale(${sparkSize / bounds.width},${sparkSize / bounds.height})`
          : "translateY(-18px) scale(.95)",
        ...(target && { borderRadius: "50%", background: "#3978fa" }),
      },
      { opacity: 1, offset: 0.23 },
      {
        transform: target ? "scale(1.018,1.045)" : "translateY(2px)",
        offset: 0.76,
      },
      { transform: "none", opacity: 1, pointerEvents: "none" },
    ],
    {
      delay,
      duration: target ? 295 : 350,
      fill: "backwards",
      easing: "ease-in-out",
    },
  )
  card.animate(
    [
      { boxShadow: "0 0 0 0 #548fff00" },
      {
        boxShadow: "0 0 0 4px #548fff21, 0 6px 22px #2e66ff33",
        borderColor: "#4780ff",
      },
      { boxShadow: "0 0 0 0 #548fff00" },
    ],
    { delay: delay + 165, duration: 750, easing: "ease-in-out" },
  )
}
