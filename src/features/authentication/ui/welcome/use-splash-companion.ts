"use client"

import {
  useAnimationControls,
  useMotionValue,
  useSpring,
  useTransform,
} from "motion/react"
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react"

const rest = { y: 0, scaleX: 1, scaleY: 1 }
const pressSpring = { bounce: 0, duration: 0.24, type: "spring" } as const
const pointerSpring = { damping: 29, mass: 0.8, stiffness: 340 }

export function useSplashCompanion(reduceMotion: boolean) {
  const companionMotion = useAnimationControls()
  const pointerX = useMotionValue(0)
  const pointerY = useMotionValue(0)
  const lookX = useSpring(pointerX, pointerSpring)
  const lookY = useSpring(pointerY, pointerSpring)
  const eyeX = useTransform(lookX, [-1, 1], [-4, 4])
  const eyeY = useTransform(lookY, [-1, 1], [-2, 2])
  const [reacting, setReacting] = useState(false)
  const reactionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined,
  )
  const pressed = useRef(false)

  useEffect(() => () => clearTimeout(reactionTimer.current), [])

  useEffect(() => {
    if (reduceMotion) companionMotion.set(rest)
  }, [companionMotion, reduceMotion])

  function centerGaze() {
    pointerX.set(0)
    pointerY.set(0)
  }

  function followPointer(event: PointerEvent<HTMLButtonElement>) {
    if (reduceMotion || event.pointerType === "touch") return
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return

    pointerX.set(
      Math.max(
        -1,
        Math.min(1, (2 * (event.clientX - bounds.left)) / bounds.width - 1),
      ),
    )
    pointerY.set(
      Math.max(
        -1,
        Math.min(1, (2 * (event.clientY - bounds.top)) / bounds.height - 1),
      ),
    )
  }

  function press() {
    if (reduceMotion) return
    pressed.current = true
    void companionMotion.start({
      scaleX: 1.035,
      scaleY: 0.945,
      transition: pressSpring,
    })
  }

  function release() {
    if (!pressed.current) return
    pressed.current = false
    if (!reduceMotion) {
      void companionMotion.start({ ...rest, transition: pressSpring })
    }
  }

  function resetPointer() {
    centerGaze()
    release()
  }

  function react() {
    pressed.current = false
    clearTimeout(reactionTimer.current)
    setReacting(true)
    reactionTimer.current = setTimeout(() => setReacting(false), 720)

    if (!reduceMotion) {
      void companionMotion.start({
        y: [null, -18, 0, 0],
        scaleX: [null, 0.97, 1.035, 1],
        scaleY: [null, 1.04, 0.96, 1],
        transition: {
          duration: 0.56,
          ease: ["easeOut", "easeIn", "easeOut"],
          times: [0, 0.34, 0.75, 1],
        },
      })
    }
  }

  return {
    companionMotion,
    gazeStyle: { x: reduceMotion ? 0 : eyeX, y: reduceMotion ? 0 : eyeY },
    interactions: {
      onBlur: resetPointer,
      onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
        if (event.key === " " && !event.repeat) press()
      },
      onKeyUp(event: KeyboardEvent<HTMLButtonElement>) {
        if (event.key === " ") release()
      },
      onPointerCancel: resetPointer,
      onPointerDown(event: PointerEvent<HTMLButtonElement>) {
        if (!event.isPrimary || event.button !== 0) return
        if (event.pointerType === "touch") centerGaze()
        press()
      },
      onPointerLeave: resetPointer,
      onPointerMove: followPointer,
      onPointerUp: release,
    },
    react,
    reacting,
  }
}
