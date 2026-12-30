"use client"

import { useEffect, useState, useSyncExternalStore } from "react"

/**
 * Development-only layout inspector.
 *
 * Press D (or use the pill in the corner) to switch it on. Hover any element to
 * see its size, its position inside the phone screen, its distance from each
 * screen edge, and its box model. Shift+click pins an element (and copies a
 * one-line description you can paste into a prompt); Shift+click again, or
 * Escape, releases it. Plain clicks still reach the app.
 *
 * Everything is measured from the live DOM, so the numbers are always the real
 * rendered values. It is mounted only when NODE_ENV is "development" and the
 * e2e test mode is off, so it never reaches production or the test runs.
 */

const SCREEN_SELECTOR = [
  "#app-device-viewport",
  ".welcome__inner",
  ".auth__inner",
  ".session-expired__stage",
  ".unauth__stage",
  ".privacy-centre-frame",
].join(",")

const GRID_SIZE = 8
const Z_INDEX = 2_147_483_000

type Box = Readonly<{
  height: number
  left: number
  top: number
  width: number
}>
type Sides = Readonly<{
  bottom: number
  left: number
  right: number
  top: number
}>

type Measurement = Readonly<{
  border: Sides
  box: Box
  details: readonly (readonly [string, string])[]
  element: Element
  margin: Sides
  padding: Sides
  path: string
  screen: Box
  selector: string
}>

type InspectorState = Readonly<{
  active: boolean
  pinned: Measurement | null
  screen: Box
}>

const emptyBox: Box = { height: 0, left: 0, top: 0, width: 0 }

function subscribeStatic() {
  return () => undefined
}

function isEditingTarget(target: EventTarget | null) {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

function isInspectorNode(target: EventTarget | null) {
  return (
    target instanceof Element &&
    target.closest("[data-layout-inspector]") !== null
  )
}

function toBox(rect: DOMRect): Box {
  return {
    height: rect.height,
    left: rect.left,
    top: rect.top,
    width: rect.width,
  }
}

function viewportBox(): Box {
  return {
    height: window.innerHeight,
    left: 0,
    top: 0,
    width: window.innerWidth,
  }
}

function findScreen(element?: Element | null): Box {
  const container =
    element?.closest(SCREEN_SELECTOR) ?? document.querySelector(SCREEN_SELECTOR)
  return container ? toBox(container.getBoundingClientRect()) : viewportBox()
}

function px(value: string) {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function sides(style: CSSStyleDeclaration, prefix: string, suffix = ""): Sides {
  return {
    bottom: px(style.getPropertyValue(`${prefix}-bottom${suffix}`)),
    left: px(style.getPropertyValue(`${prefix}-left${suffix}`)),
    right: px(style.getPropertyValue(`${prefix}-right${suffix}`)),
    top: px(style.getPropertyValue(`${prefix}-top${suffix}`)),
  }
}

function describe(element: Element) {
  const tag = element.tagName.toLowerCase()
  if (element.id) return `${tag}#${element.id}`
  const classes = [...element.classList].slice(0, 2)
  return classes.length > 0 ? `${tag}.${classes.join(".")}` : tag
}

function pathOf(element: Element) {
  const parts: string[] = []
  let current: Element | null = element
  while (current && current !== document.body && parts.length < 3) {
    parts.unshift(describe(current))
    if (current.id) break
    current = current.parentElement
  }
  return parts.join(" > ")
}

function round(value: number) {
  return Math.round(value * 10) / 10
}

function measure(element: Element): Measurement {
  const style = getComputedStyle(element)
  const rect = element.getBoundingClientRect()
  const details: [string, string][] = [
    ["display", style.display],
    ["position", style.position],
    ["font", `${style.fontSize} / ${style.lineHeight} · ${style.fontWeight}`],
    ["color", style.color],
    ["background", style.backgroundColor],
    ["radius", style.borderRadius],
  ]
  if (style.gap && style.gap !== "normal") details.push(["gap", style.gap])

  return {
    border: sides(style, "border", "-width"),
    box: toBox(rect),
    details,
    element,
    margin: sides(style, "margin"),
    padding: sides(style, "padding"),
    path: pathOf(element),
    screen: findScreen(element),
    selector: describe(element),
  }
}

function distances(measurement: Measurement) {
  const { box, screen } = measurement
  return {
    bottom: round(screen.top + screen.height - (box.top + box.height)),
    left: round(box.left - screen.left),
    right: round(screen.left + screen.width - (box.left + box.width)),
    top: round(box.top - screen.top),
  }
}

function summary(measurement: Measurement) {
  const { box } = measurement
  const gap = distances(measurement)
  return (
    `${measurement.path} — ${round(box.width)}×${round(box.height)}px, ` +
    `${gap.left}px from left, ${gap.top}px from top, ` +
    `${gap.right}px from right, ${gap.bottom}px from bottom of the screen`
  )
}

const chip = {
  background: "#111827",
  borderRadius: 4,
  color: "#fff",
  font: "600 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace",
  padding: "3px 5px",
  position: "absolute",
  whiteSpace: "nowrap",
} as const

function Rect({
  box,
  style,
}: Readonly<{ box: Box; style: React.CSSProperties }>) {
  return (
    <div
      style={{
        height: box.height,
        left: box.left,
        position: "fixed",
        top: box.top,
        width: box.width,
        ...style,
      }}
    />
  )
}

function Measure({
  measurement,
  pinned,
}: Readonly<{ measurement: Measurement; pinned: boolean }>) {
  const { border, box, margin, padding, screen } = measurement
  const gap = distances(measurement)
  const centerX = box.left + box.width / 2
  const centerY = box.top + box.height / 2

  const marginBox: Box = {
    height: box.height + margin.top + margin.bottom,
    left: box.left - margin.left,
    top: box.top - margin.top,
    width: box.width + margin.left + margin.right,
  }
  const contentBox: Box = {
    height: Math.max(
      0,
      box.height - border.top - border.bottom - padding.top - padding.bottom,
    ),
    left: box.left + border.left + padding.left,
    top: box.top + border.top + padding.top,
    width: Math.max(
      0,
      box.width - border.left - border.right - padding.left - padding.right,
    ),
  }
  const labelAbove = box.top > 28
  const line = { background: "#e5484d", position: "fixed" } as const
  const edgeLabel = {
    ...chip,
    background: "#e5484d",
    position: "fixed",
    transform: "translate(-50%, -50%)",
  } as const

  return (
    <>
      <Rect
        box={marginBox}
        style={{ background: "rgba(246, 178, 107, 0.4)" }}
      />
      <Rect box={box} style={{ background: "rgba(147, 196, 125, 0.45)" }} />
      <Rect
        box={contentBox}
        style={{ background: "rgba(111, 168, 220, 0.55)" }}
      />
      <Rect
        box={box}
        style={{
          outline: `${pinned ? 2 : 1}px ${pinned ? "solid" : "dashed"} #2f6bf6`,
          outlineOffset: -1,
        }}
      />

      {gap.left > 0.5 ? (
        <>
          <div
            style={{
              ...line,
              height: 1,
              left: screen.left,
              top: centerY,
              width: gap.left,
            }}
          />
          <span
            style={{
              ...edgeLabel,
              left: screen.left + gap.left / 2,
              top: centerY,
            }}
          >
            {gap.left}
          </span>
        </>
      ) : null}
      {gap.right > 0.5 ? (
        <>
          <div
            style={{
              ...line,
              height: 1,
              left: box.left + box.width,
              top: centerY,
              width: gap.right,
            }}
          />
          <span
            style={{
              ...edgeLabel,
              left: box.left + box.width + gap.right / 2,
              top: centerY,
            }}
          >
            {gap.right}
          </span>
        </>
      ) : null}
      {gap.top > 0.5 ? (
        <>
          <div
            style={{
              ...line,
              height: gap.top,
              left: centerX,
              top: screen.top,
              width: 1,
            }}
          />
          <span
            style={{
              ...edgeLabel,
              left: centerX,
              top: screen.top + gap.top / 2,
            }}
          >
            {gap.top}
          </span>
        </>
      ) : null}
      {gap.bottom > 0.5 ? (
        <>
          <div
            style={{
              ...line,
              height: gap.bottom,
              left: centerX,
              top: box.top + box.height,
              width: 1,
            }}
          />
          <span
            style={{
              ...edgeLabel,
              left: centerX,
              top: box.top + box.height + gap.bottom / 2,
            }}
          >
            {gap.bottom}
          </span>
        </>
      ) : null}

      <span
        style={{
          ...chip,
          background: "#2f6bf6",
          left: Math.max(4, box.left),
          position: "fixed",
          top: labelAbove ? box.top - 22 : box.top + box.height + 4,
        }}
      >
        {round(box.width)} × {round(box.height)}
      </span>
    </>
  )
}

function SidesText({
  label,
  sides,
}: Readonly<{ label: string; sides: Sides }>) {
  return (
    <>
      <dt>{label}</dt>
      <dd>
        {round(sides.top)} {round(sides.right)} {round(sides.bottom)}{" "}
        {round(sides.left)}
      </dd>
    </>
  )
}

function Panel({
  measurement,
  pinned,
  screen,
}: Readonly<{
  measurement: Measurement | null
  pinned: boolean
  screen: Box
}>) {
  const gap = measurement ? distances(measurement) : null
  const rows: readonly (readonly [string, string])[] = measurement
    ? [
        [
          "size",
          `${round(measurement.box.width)} × ${round(measurement.box.height)} px`,
        ],
        ["from left / top", `${gap?.left ?? 0} / ${gap?.top ?? 0} px`],
        ["from right / bottom", `${gap?.right ?? 0} / ${gap?.bottom ?? 0} px`],
        ...measurement.details,
      ]
    : []

  return (
    <div
      style={{
        background: "rgba(17, 24, 39, 0.94)",
        borderRadius: 10,
        bottom: 12,
        boxShadow: "0 8px 30px rgba(0, 0, 0, 0.35)",
        color: "#e5e7eb",
        font: "12px/1.45 ui-monospace, SFMono-Regular, Menlo, monospace",
        left: 12,
        maxWidth: 300,
        padding: "10px 12px",
        pointerEvents: "none",
        position: "fixed",
        width: "min(300px, calc(100vw - 24px))",
      }}
    >
      <div style={{ color: "#93c5fd", fontWeight: 700, marginBottom: 6 }}>
        Screen {round(screen.width)} × {round(screen.height)} px
        {pinned ? " · pinned" : ""}
      </div>
      {measurement ? (
        <>
          <div
            style={{
              color: "#fff",
              fontWeight: 700,
              overflowWrap: "anywhere",
              wordBreak: "break-word",
            }}
          >
            {measurement.selector}
          </div>
          <div style={{ color: "#9ca3af", marginBottom: 6 }}>
            {measurement.path}
          </div>
          <dl
            style={{
              display: "grid",
              gap: "1px 10px",
              gridTemplateColumns: "auto 1fr",
              margin: 0,
            }}
          >
            {rows.map(([name, value]) => (
              <div key={name} style={{ display: "contents" }}>
                <dt style={{ color: "#9ca3af" }}>{name}</dt>
                <dd style={{ margin: 0 }}>{value}</dd>
              </div>
            ))}
            <div style={{ display: "contents", color: "#9ca3af" }}>
              <SidesText label="margin" sides={measurement.margin} />
            </div>
            <div style={{ display: "contents", color: "#9ca3af" }}>
              <SidesText label="padding" sides={measurement.padding} />
            </div>
          </dl>
        </>
      ) : (
        <div style={{ color: "#9ca3af" }}>Hover any element to measure it.</div>
      )}
      <div style={{ color: "#6b7280", marginTop: 6 }}>
        Shift+click pins and copies · Esc releases · D turns off
      </div>
    </div>
  )
}

export function LayoutInspector() {
  const mounted = useSyncExternalStore(
    subscribeStatic,
    () => true,
    () => false,
  )
  const [state, setState] = useState<InspectorState>({
    active: false,
    pinned: null,
    screen: emptyBox,
  })
  const [hovered, setHovered] = useState<Measurement | null>(null)
  const { active, pinned, screen } = state

  // Toggle with D. Always listening so it can be switched on.
  useEffect(() => {
    function toggle() {
      setHovered(null)
      setState((current) =>
        current.active
          ? { active: false, pinned: null, screen: current.screen }
          : { active: true, pinned: null, screen: findScreen() },
      )
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setState((current) =>
          current.pinned ? { ...current, pinned: null } : current,
        )
        return
      }
      if (
        event.key.toLowerCase() !== "d" ||
        event.defaultPrevented ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isEditingTarget(event.target)
      ) {
        return
      }
      toggle()
    }

    window.addEventListener("keydown", onKeyDown)
    window.addEventListener("traketo:toggle-inspector", toggle)
    return () => {
      window.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("traketo:toggle-inspector", toggle)
    }
  }, [])

  // Measuring listeners run only while the inspector is on.
  useEffect(() => {
    if (!active) return

    let frame = 0
    const schedule = (work: () => void) => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(work)
    }

    function onMove(event: MouseEvent) {
      const target = event.target
      if (!(target instanceof Element) || isInspectorNode(target)) return
      schedule(() => setHovered(measure(target)))
    }

    function onClick(event: MouseEvent) {
      const target = event.target
      if (!event.shiftKey || !(target instanceof Element)) return
      if (isInspectorNode(target)) return
      event.preventDefault()
      event.stopPropagation()
      const next = measure(target)
      setState((current) => ({
        ...current,
        pinned: current.pinned?.element === target ? null : next,
      }))
      void navigator.clipboard?.writeText(summary(next)).catch(() => undefined)
    }

    function remeasure() {
      schedule(() => {
        setState((current) => ({
          ...current,
          pinned:
            current.pinned && current.pinned.element.isConnected
              ? measure(current.pinned.element)
              : null,
          screen: findScreen(current.pinned?.element),
        }))
        setHovered((current) =>
          current && current.element.isConnected
            ? measure(current.element)
            : null,
        )
      })
    }

    document.addEventListener("mousemove", onMove, true)
    document.addEventListener("click", onClick, true)
    window.addEventListener("resize", remeasure)
    document.addEventListener("scroll", remeasure, true)
    return () => {
      cancelAnimationFrame(frame)
      document.removeEventListener("mousemove", onMove, true)
      document.removeEventListener("click", onClick, true)
      window.removeEventListener("resize", remeasure)
      document.removeEventListener("scroll", remeasure, true)
    }
  }, [active])

  if (!mounted) return null

  const shown = pinned ?? hovered
  const gridBox = shown?.screen ?? screen

  return (
    <div data-layout-inspector="">
      <button
        data-layout-inspector=""
        onClick={() =>
          window.dispatchEvent(new CustomEvent("traketo:toggle-inspector"))
        }
        style={{
          background: active ? "#16a34a" : "#111827",
          border: 0,
          borderRadius: 999,
          bottom: 12,
          boxShadow: "0 4px 14px rgba(0, 0, 0, 0.3)",
          color: "#fff",
          cursor: "pointer",
          font: "600 11px/1 ui-monospace, SFMono-Regular, Menlo, monospace",
          opacity: active ? 1 : 0.7,
          padding: "8px 11px",
          position: "fixed",
          right: 12,
          zIndex: Z_INDEX + 2,
        }}
        type="button"
      >
        {active ? "Inspector ON" : "Inspect"} · D
      </button>

      {active ? (
        <div
          style={{
            inset: 0,
            pointerEvents: "none",
            position: "fixed",
            zIndex: Z_INDEX,
          }}
        >
          <Rect
            box={gridBox}
            style={{
              backgroundImage:
                "linear-gradient(to right, rgba(47, 107, 246, 0.13) 1px, transparent 1px), linear-gradient(to bottom, rgba(47, 107, 246, 0.13) 1px, transparent 1px)",
              backgroundSize: `${GRID_SIZE}px ${GRID_SIZE}px`,
              outline: "1px dashed rgba(47, 107, 246, 0.6)",
            }}
          />
          {shown ? (
            <Measure measurement={shown} pinned={pinned !== null} />
          ) : null}
          <div style={{ zIndex: Z_INDEX + 1 }}>
            <Panel
              measurement={shown}
              pinned={pinned !== null}
              screen={gridBox}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}
