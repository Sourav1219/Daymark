"use client"

import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  type MotionValue,
} from "motion/react"
import { Check } from "lucide-react"
import { useEffect, useId, useRef, useState, type CSSProperties } from "react"

import { triggerHaptic } from "@/lib/platform/platform-bridge"

/** Natural size of the scene; it is scaled to fit by its parent. */
export const sceneWidth = 320
export const sceneHeight = 270

const core = { x: 160, y: 132 }

/** Task stars, in the order the beam visits them before reaching the core. */
const nodes = [
  { x: 34, y: 190 },
  { x: 66, y: 94 },
  { x: 128, y: 46 },
  { x: 216, y: 56 },
  { x: 278, y: 128 },
  { x: 230, y: 212 },
  { x: 146, y: 222 },
] as const

/** Finished-task pills shown beside some stars as they light up. */
const labels = [
  { node: 1, text: "Morning run", x: -8, y: -42 },
  { node: 3, text: "Report done", x: -30, y: -44 },
  { node: 5, text: "25 min focus", x: -40, y: 18 },
] as const

const segmentStart = (index: number) => 0.35 + index * 0.5
const segmentDuration = 0.42
const coreFlareAt = segmentStart(nodes.length) + segmentDuration
const cycleSeconds = 8.5

/** Deterministic pseudo-random numbers, so server and client agree. */
function seeded(seed: number) {
  let value = seed
  return () => {
    value = (value * 9301 + 49297) % 233280
    return value / 233280
  }
}

function makeStars(count: number, seed: number) {
  const random = seeded(seed)
  return Array.from({ length: count }, () => ({
    delay: random() * 4,
    duration: 2.4 + random() * 3,
    r: 0.6 + random() * 1.4,
    x: random() * sceneWidth,
    y: random() * sceneHeight,
  }))
}

const farStars = makeStars(34, 7)
const nearStars = makeStars(14, 42)

function StarLayer({
  depth,
  lookX,
  lookY,
  stars,
}: Readonly<{
  depth: number
  lookX: MotionValue<number>
  lookY: MotionValue<number>
  stars: ReturnType<typeof makeStars>
}>) {
  const x = useTransform(lookX, [-1, 1], [-depth, depth])
  const y = useTransform(lookY, [-1, 1], [-depth, depth])
  return (
    <motion.g style={{ x, y }}>
      {stars.map((star, index) => (
        <circle
          className="wl-twinkle"
          cx={star.x}
          cy={star.y}
          fill="#ffffff"
          key={index}
          r={star.r}
          style={
            {
              "--wl-twinkle-delay": `${star.delay}s`,
              "--wl-twinkle-duration": `${star.duration}s`,
            } as CSSProperties
          }
        />
      ))}
    </motion.g>
  )
}

/** One run of the story: stars ignite, the beam links them, the core flares. */
function Cycle({ id, still }: Readonly<{ id: string; still: boolean }>) {
  const points = [...nodes, core]
  const at = (time: number) => (still ? 0 : time)

  return (
    <motion.g exit={{ opacity: 0, transition: { duration: 0.8 } }}>
      {/* Beam segments */}
      {points.slice(0, -1).map((from, index) => {
        const to = points[index + 1] ?? core
        const start = at(segmentStart(index))
        return (
          <g key={`segment-${index}`}>
            <motion.line
              animate={{ pathLength: 1 }}
              initial={{ pathLength: still ? 1 : 0 }}
              stroke={`url(#${id}-beam)`}
              strokeLinecap="round"
              strokeWidth="2.2"
              transition={{
                delay: start,
                duration: segmentDuration,
                ease: "easeInOut",
              }}
              x1={from.x}
              x2={to.x}
              y1={from.y}
              y2={to.y}
            />
            {!still ? (
              <motion.circle
                animate={{
                  cx: [from.x, to.x],
                  cy: [from.y, to.y],
                  opacity: [0, 1, 1, 0],
                }}
                fill="#ffffff"
                filter={`url(#${id}-glow)`}
                initial={{ cx: from.x, cy: from.y, opacity: 0 }}
                r="3.2"
                transition={{
                  delay: start,
                  duration: segmentDuration,
                  ease: "easeInOut",
                  opacity: {
                    delay: start,
                    duration: segmentDuration,
                    times: [0, 0.1, 0.8, 1],
                  },
                }}
              />
            ) : null}
          </g>
        )
      })}

      {/* Task stars */}
      {nodes.map((node, index) => {
        const lit = at(
          index === 0 ? 0.15 : segmentStart(index - 1) + segmentDuration,
        )
        return (
          <g key={`node-${index}`}>
            {!still ? (
              <motion.circle
                animate={{ opacity: [0, 0.7, 0], r: [4, 22] }}
                cx={node.x}
                cy={node.y}
                fill="none"
                initial={{ opacity: 0, r: 4 }}
                stroke="#9fe7ff"
                strokeWidth="1.5"
                transition={{ delay: lit, duration: 0.9, ease: "easeOut" }}
              />
            ) : null}
            <circle
              cx={node.x}
              cy={node.y}
              fill="#ffffff"
              opacity="0.25"
              r="2.4"
            />
            <motion.circle
              animate={{ opacity: 1, scale: 1 }}
              cx={node.x}
              cy={node.y}
              fill="#bff3ff"
              filter={`url(#${id}-glow)`}
              initial={{ opacity: still ? 1 : 0, scale: still ? 1 : 0 }}
              r="4.6"
              style={{
                originX: `${node.x}px`,
                originY: `${node.y}px`,
                transformBox: "view-box",
              }}
              transition={{
                damping: 10,
                delay: lit,
                stiffness: 260,
                type: "spring",
              }}
            />
          </g>
        )
      })}

      {/* Core flare and shockwave when the beam arrives */}
      {!still ? (
        <>
          <motion.circle
            animate={{ opacity: [0, 0.9, 0], r: [18, 120] }}
            cx={core.x}
            cy={core.y}
            fill="none"
            initial={{ opacity: 0, r: 18 }}
            stroke="#ffe7a3"
            strokeWidth="2"
            transition={{ delay: coreFlareAt, duration: 1.3, ease: "easeOut" }}
          />
          <motion.circle
            animate={{ opacity: [0, 0.85, 0], r: [16, 70] }}
            cx={core.x}
            cy={core.y}
            fill={`url(#${id}-flare)`}
            initial={{ opacity: 0, r: 16 }}
            transition={{ delay: coreFlareAt, duration: 1.1, ease: "easeOut" }}
          />
        </>
      ) : null}
    </motion.g>
  )
}

/**
 * Constellation of progress: scattered task stars light up one by one, a
 * beam links them and spirals into a radiant core, which flares, then the sky
 * settles and the story begins again. Small tasks add up to a bright day.
 */
export function SplashConstellation({
  delay = 0,
}: Readonly<{ delay?: number }>) {
  const reduceMotion = useReducedMotion()
  const id = useId().replace(/:/g, "")
  const scene = useRef<HTMLDivElement>(null)
  const [cycle, setCycle] = useState(0)
  const [started, setStarted] = useState(false)
  const [flares, setFlares] = useState(0)
  const [labelsOn, setLabelsOn] = useState<readonly number[]>([])

  const lookX = useMotionValue(0)
  const lookY = useMotionValue(0)
  const smoothX = useSpring(lookX, { damping: 20, stiffness: 90 })
  const smoothY = useSpring(lookY, { damping: 20, stiffness: 90 })
  const tiltY = useTransform(smoothX, [-1, 1], [-9, 9])
  const tiltX = useTransform(smoothY, [-1, 1], [7, -7])

  // Parallax and tilt follow the finger or mouse anywhere on the screen.
  useEffect(() => {
    if (reduceMotion) return
    function onMove(event: PointerEvent) {
      const box = scene.current?.getBoundingClientRect()
      if (!box) return
      lookX.set(
        Math.max(
          -1,
          Math.min(1, (event.clientX - (box.left + box.width / 2)) / 220),
        ),
      )
      lookY.set(
        Math.max(
          -1,
          Math.min(1, (event.clientY - (box.top + box.height / 2)) / 220),
        ),
      )
    }
    window.addEventListener("pointermove", onMove)
    return () => window.removeEventListener("pointermove", onMove)
  }, [lookX, lookY, reduceMotion])

  // Start after the screen's entrance, then loop the story.
  useEffect(() => {
    if (reduceMotion) return
    const begin = window.setTimeout(() => setStarted(true), delay * 1000)
    return () => window.clearTimeout(begin)
  }, [delay, reduceMotion])

  useEffect(() => {
    if (!started) return
    const timers = labels.map((label) =>
      window.setTimeout(
        () => setLabelsOn((current) => [...current, label.node]),
        (segmentStart(label.node - 1) + segmentDuration) * 1000,
      ),
    )
    const clear = window.setTimeout(
      () => setLabelsOn([]),
      (cycleSeconds - 1.2) * 1000,
    )
    const next = window.setTimeout(
      () => setCycle((value) => value + 1),
      cycleSeconds * 1000,
    )
    return () => {
      timers.forEach((timer) => window.clearTimeout(timer))
      window.clearTimeout(clear)
      window.clearTimeout(next)
    }
  }, [cycle, started])

  function flare() {
    triggerHaptic("success")
    setFlares((value) => value + 1)
  }

  const still = Boolean(reduceMotion)

  return (
    <div
      className="relative"
      ref={scene}
      style={{ height: sceneHeight, perspective: 700, width: sceneWidth }}
    >
      <motion.div
        aria-label="Task stars lighting up and linking into a bright core. Tap to make it flare."
        className="relative h-full w-full cursor-pointer touch-manipulation"
        onClick={flare}
        role="img"
        style={{
          rotateX: tiltX,
          rotateY: tiltY,
          transformStyle: "preserve-3d",
        }}
      >
        <svg
          className="absolute inset-0 overflow-visible"
          height={sceneHeight}
          viewBox={`0 0 ${sceneWidth} ${sceneHeight}`}
          width={sceneWidth}
        >
          <defs>
            <linearGradient
              gradientUnits="userSpaceOnUse"
              id={`${id}-beam`}
              x1="0"
              x2={sceneWidth}
              y1="0"
              y2={sceneHeight}
            >
              <stop offset="0%" stopColor="#8fe9ff" />
              <stop offset="60%" stopColor="#c7b8ff" />
              <stop offset="100%" stopColor="#ffd98a" />
            </linearGradient>
            <radialGradient id={`${id}-core`}>
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="35%" stopColor="#fff2c2" />
              <stop offset="70%" stopColor="#ffc947" />
              <stop offset="100%" stopColor="#ff9f1c" stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`${id}-flare`}>
              <stop offset="0%" stopColor="#fff6d6" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#ffc947" stopOpacity="0" />
            </radialGradient>
            <radialGradient id={`${id}-corona`}>
              <stop offset="0%" stopColor="#ffd45e" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#ffd45e" stopOpacity="0" />
            </radialGradient>
            <filter
              height="400%"
              id={`${id}-glow`}
              width="400%"
              x="-150%"
              y="-150%"
            >
              <feGaussianBlur result="blur" stdDeviation="3" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          <StarLayer
            depth={6}
            lookX={smoothX}
            lookY={smoothY}
            stars={farStars}
          />
          <StarLayer
            depth={14}
            lookX={smoothX}
            lookY={smoothY}
            stars={nearStars}
          />

          {/* Slowly turning rays and corona behind the core */}
          <motion.g
            animate={still ? {} : { rotate: 360 }}
            style={{
              originX: `${core.x}px`,
              originY: `${core.y}px`,
              transformBox: "view-box",
            }}
            transition={{ duration: 40, ease: "linear", repeat: Infinity }}
          >
            {Array.from({ length: 12 }, (_, index) => {
              const angle = (index / 12) * Math.PI * 2
              const long = index % 2 === 0
              return (
                <line
                  key={index}
                  opacity={long ? 0.28 : 0.14}
                  stroke="#ffe3a0"
                  strokeLinecap="round"
                  strokeWidth={long ? 1.6 : 1}
                  x1={core.x + Math.cos(angle) * 26}
                  x2={core.x + Math.cos(angle) * (long ? 62 : 44)}
                  y1={core.y + Math.sin(angle) * 26}
                  y2={core.y + Math.sin(angle) * (long ? 62 : 44)}
                />
              )
            })}
          </motion.g>
          <motion.circle
            animate={still ? {} : { r: [40, 48, 40] }}
            cx={core.x}
            cy={core.y}
            fill={`url(#${id}-corona)`}
            r="44"
            transition={{ duration: 4, ease: "easeInOut", repeat: Infinity }}
          />

          <AnimatePresence>
            {started || still ? (
              <Cycle id={id} key={cycle} still={still} />
            ) : null}
          </AnimatePresence>

          {/* The core itself, with a four-point glint */}
          <motion.g
            animate={still ? { scale: 1 } : { scale: [1, 1.06, 1] }}
            style={{
              originX: `${core.x}px`,
              originY: `${core.y}px`,
              transformBox: "view-box",
            }}
            transition={{ duration: 3, ease: "easeInOut", repeat: Infinity }}
          >
            <circle cx={core.x} cy={core.y} fill={`url(#${id}-core)`} r="24" />
            <circle cx={core.x} cy={core.y} fill="#ffffff" r="7" />
            <path
              d={`M${core.x} ${core.y - 22} C${core.x + 1.4} ${core.y - 4} ${core.x + 4} ${core.y - 1.4} ${core.x + 22} ${core.y} C${core.x + 4} ${core.y + 1.4} ${core.x + 1.4} ${core.y + 4} ${core.x} ${core.y + 22} C${core.x - 1.4} ${core.y + 4} ${core.x - 4} ${core.y + 1.4} ${core.x - 22} ${core.y} C${core.x - 4} ${core.y - 1.4} ${core.x - 1.4} ${core.y - 4} ${core.x} ${core.y - 22} Z`}
              fill="#ffffff"
              opacity="0.9"
            />
          </motion.g>

          {/* Tap: flare and sparks */}
          <AnimatePresence>
            {flares > 0 ? (
              <motion.g exit={{ opacity: 0 }} key={flares}>
                <motion.circle
                  animate={{ opacity: [0.9, 0], r: [20, 110] }}
                  cx={core.x}
                  cy={core.y}
                  fill={`url(#${id}-flare)`}
                  initial={{ opacity: 0.9, r: 20 }}
                  transition={{ duration: 0.9, ease: "easeOut" }}
                />
                {Array.from({ length: 10 }, (_, index) => {
                  const angle = (index / 10) * Math.PI * 2
                  return (
                    <motion.circle
                      animate={{
                        cx: core.x + Math.cos(angle) * 110,
                        cy: core.y + Math.sin(angle) * 92,
                        opacity: [1, 0],
                      }}
                      cx={core.x}
                      cy={core.y}
                      fill={index % 2 ? "#ffd98a" : "#bff3ff"}
                      filter={`url(#${id}-glow)`}
                      initial={{ cx: core.x, cy: core.y, opacity: 1 }}
                      key={index}
                      r="2.6"
                      transition={{ duration: 0.9, ease: "easeOut" }}
                    />
                  )
                })}
              </motion.g>
            ) : null}
          </AnimatePresence>
        </svg>

        {/* Finished-task pills beside the stars */}
        <AnimatePresence>
          {labels
            .filter((label) => labelsOn.includes(label.node))
            .map((label) => {
              const node = nodes[label.node] ?? nodes[0]
              return (
                <motion.span
                  animate={{ filter: "blur(0px)", opacity: 1, scale: 1, y: 0 }}
                  className="absolute flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-extrabold whitespace-nowrap text-white"
                  exit={{ filter: "blur(4px)", opacity: 0, scale: 0.9 }}
                  initial={{
                    filter: "blur(4px)",
                    opacity: 0,
                    scale: 0.7,
                    y: 6,
                  }}
                  key={label.node}
                  style={{
                    backdropFilter: "blur(10px)",
                    background: "rgba(255,255,255,0.16)",
                    border: "1px solid rgba(255,255,255,0.3)",
                    left: node.x + label.x,
                    top: node.y + label.y,
                    WebkitBackdropFilter: "blur(10px)",
                  }}
                  transition={{ damping: 16, stiffness: 260, type: "spring" }}
                >
                  <span className="grid size-4 place-items-center rounded-full bg-[#7dffb2]">
                    <Check
                      aria-hidden="true"
                      className="size-2.5 text-[#0b3b22]"
                      strokeWidth={4}
                    />
                  </span>
                  {label.text}
                </motion.span>
              )
            })}
        </AnimatePresence>
      </motion.div>
    </div>
  )
}
