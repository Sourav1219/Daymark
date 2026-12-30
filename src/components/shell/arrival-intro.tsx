"use client"

import { useSearchParams } from "next/navigation"
import { useEffect, useLayoutEffect, useState } from "react"

import { BrandLockup } from "@/components/brand/traketo-brand"
import {
  clearArrival,
  peekArrival,
} from "@/features/authentication/client/arrival-signal"
import { greetingFor } from "@/lib/formatting/greeting"
import { useBrowserRender } from "@/lib/hooks/use-browser-render"
import "@/app/styles/arrival-intro.css"

type Props = Readonly<{ userName: string; timezone: string }>

export function ArrivalIntro(props: Props) {
  return useBrowserRender() ? <Greeting {...props} /> : null
}

function Greeting({ userName, timezone }: Props) {
  const search = useSearchParams()
  const [kind, setKind] = useState(() => peekArrival(search))
  const [now] = useState(() => new Date())

  // Capture the return once, before paint. A refresh during the fade can't replay it.
  useLayoutEffect(clearArrival, [])
  useEffect(() => {
    if (!kind) return
    const dismiss = () => setKind(null)
    const onKey = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" ||
        event.key === "Enter" ||
        event.key === "Tab"
      )
        dismiss()
    }
    const timer = window.setTimeout(dismiss, 1500)
    window.addEventListener("keydown", onKey)
    window.addEventListener("pagehide", dismiss)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener("keydown", onKey)
      window.removeEventListener("pagehide", dismiss)
    }
  }, [kind])

  if (!kind) return null
  const signup = kind === "signup"
  const greeting = greetingFor(now.toISOString(), timezone)
  const part = signup ? "signup" : greeting.part
  const name = userName.trim().split(/\s+/u)[0] || "there"

  return (
    <div className="arrival" data-part={part} onClick={() => setKind(null)}>
      <BrandLockup size={26} />
      <div className="arrival__content" role="status">
        <svg aria-hidden="true" viewBox="0 0 220 145" className="arrival__art">
          {signup ? <TaskArt /> : <SkyArt part={part} />}
        </svg>
        <p className="arrival__greeting">
          {signup ? "Welcome to Traketo" : greeting.text},{" "}
          <strong>
            {name}
            {!signup && greeting.ask ? "?" : ""}
          </strong>
        </p>
        <p className="arrival__detail">
          {signup
            ? "Let’s plan your first day."
            : now.toLocaleDateString(undefined, {
                weekday: "long",
                day: "numeric",
                month: "long",
                timeZone: timezone,
              })}
        </p>
      </div>
    </div>
  )
}

function Star({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${size})`}
      fill="currentColor"
      d="M0 -10 Q1 -1 9 0 Q1 1 0 10 Q-1 1 -9 0 Q-1 -1 0 -10Z"
    />
  )
}

function SkyArt({ part }: { part: string }) {
  const moon = part === "evening" || part === "night"
  return (
    <>
      <defs>
        <linearGradient id="arrival-sky" x2=".9" y2="1">
          <stop stopColor={moon ? "#83afff" : "#ffe684"} />
          <stop offset="1" stopColor={moon ? "#514bdf" : "#ff9a39"} />
        </linearGradient>
      </defs>
      <circle cx="110" cy="72" r="67" fill="currentColor" opacity=".10" />
      <circle cx="110" cy="72" r="58" fill="currentColor" opacity=".12" />
      {moon ? (
        <>
          <path
            d="M122 28 A44 44 0 1 0 154 84 A37 37 0 0 1 122 28"
            fill="url(#arrival-sky)"
          />
          <Star x={142} y={49} size={1.22} />
          <Star x={161} y={31} size={0.55} />
          <Star x={52} y={55} size={0.75} />
        </>
      ) : (
        <g transform={part === "morning" ? "translate(0 15)" : undefined}>
          <circle cx="110" cy="66" r="32" fill="url(#arrival-sky)" />
          {Array.from({ length: 12 }, (_, i) => (
            <path
              key={i}
              transform={`rotate(${i * 30} 110 66)`}
              d="M110 19v7"
              stroke="#ffb849"
              strokeWidth="4"
              strokeLinecap="round"
            />
          ))}
        </g>
      )}
      <path
        d="M26 110a13 13 0 0 1 13-13a23 23 0 0 1 44 0a13 13 0 0 1 15 13Z"
        fill="white"
      />
      <path
        d="M127 119a12 12 0 0 1 13-12a19 19 0 0 1 36-2a14 14 0 0 1 16 14Z"
        fill="white"
      />
    </>
  )
}

function TaskArt() {
  return (
    <>
      <circle cx="110" cy="72" r="67" fill="#deebff" />
      <rect
        x="68"
        y="28"
        width="86"
        height="92"
        rx="16"
        fill="#9bbaff"
        transform="rotate(12 110 74)"
      />
      <rect
        x="61"
        y="23"
        width="89"
        height="100"
        rx="16"
        fill="white"
        stroke="#d3e3ff"
      />
      <path
        d="M79 44h32"
        stroke="#1b2a52"
        strokeWidth="6"
        strokeLinecap="round"
      />
      {[65, 84, 103].map((y, i) => (
        <g key={y}>
          <circle
            cx="81"
            cy={y}
            r="6"
            fill={i ? "white" : "#2f6bf6"}
            stroke={i ? "#ccd9ef" : "#2f6bf6"}
            strokeWidth="1.6"
          />
          <path
            d={`M95 ${y}h${i === 2 ? 19 : 35}`}
            stroke="#dce6f8"
            strokeWidth="5"
            strokeLinecap="round"
          />
        </g>
      ))}
      <path d="M78 65l2 2 4-4" fill="none" stroke="white" strokeWidth="1.6" />
      <circle
        cx="146"
        cy="110"
        r="23"
        fill="#2f6bf6"
        stroke="white"
        strokeWidth="4"
      />
      <path
        className="arrival__tick"
        d="M137 110l6 6 12-13"
        stroke="white"
        fill="none"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Star x={47} y={54} size={0.85} />
      <Star x={177} y={40} />
      <Star x={189} y={58} size={0.48} />
    </>
  )
}
