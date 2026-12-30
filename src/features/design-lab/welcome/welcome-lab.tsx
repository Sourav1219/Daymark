"use client"

import { RotateCcw, Signal, Wifi } from "lucide-react"
import { useState, type CSSProperties } from "react"

import "./welcome-lab.css"

import { ConceptFlow, onboardingSeenKey } from "./concept-flow"
import { ConceptPager } from "./concept-pager"
import { ConceptPreview } from "./concept-preview"
import { ConceptSheet } from "./concept-sheet"

const concepts = {
  flow: {
    Component: ConceptFlow,
    label: "D · Combined",
    note: "First launch: three intro pages (live preview first), then the sign-in sheet. Later launches open straight on the sheet. Switch below to try both.",
    onDark: false,
  },
  pager: {
    Component: ConceptPager,
    label: "A · Onboarding",
    note: "Swipe through three pages (plan, focus, grow), then sign up. The classic Android first run.",
    onDark: false,
  },
  preview: {
    Component: ConceptPreview,
    label: "C · Live preview",
    note: "The screen shows the app working (tasks ticking off, a focus session, points landing) before sign-up.",
    onDark: false,
  },
  sheet: {
    Component: ConceptSheet,
    label: "B · Splash + sheet",
    note: "A branded splash with every way in on one bottom sheet: Google, email or sign in. Fewest taps to an account.",
    onDark: true,
  },
} as const

type ConceptKey = keyof typeof concepts
const order: readonly ConceptKey[] = ["flow", "pager", "sheet", "preview"]

const devices = {
  compact: { height: 780, label: "Compact 360×780", width: 360 },
  pixel: { height: 915, label: "Pixel 412×915", width: 412 },
} as const

type DeviceKey = keyof typeof devices

function StatusBar() {
  return (
    <div aria-hidden="true" className="wl-statusbar">
      <span>9:41</span>
      <span className="wl-statusbar__icons">
        <Signal className="size-3.5" strokeWidth={2.6} />
        <Wifi className="size-3.5" strokeWidth={2.6} />
        <span
          className="relative h-[11px] w-[22px] rounded-[3px] border-[1.5px]"
          style={{ borderColor: "currentColor" }}
        >
          <span
            className="absolute inset-[1.5px] right-[5px] rounded-[1px]"
            style={{ background: "currentColor" }}
          />
        </span>
      </span>
    </div>
  )
}

/** Compares welcome-screen concepts inside an Android-sized phone. */
export function WelcomeLab() {
  const [concept, setConcept] = useState<ConceptKey>("flow")
  const [returning, setReturning] = useState(false)

  function simulate(next: boolean) {
    if (next) window.localStorage.setItem(onboardingSeenKey, "1")
    else window.localStorage.removeItem(onboardingSeenKey)
    setReturning(next)
    setReplay((value) => value + 1)
  }
  const [device, setDevice] = useState<DeviceKey>("pixel")
  const [replay, setReplay] = useState(0)
  const { Component, note, onDark } = concepts[concept]
  const size = devices[device]

  return (
    <main className="wl-stage">
      <div className="wl-toolbar">
        <div aria-label="Concept" className="wl-segment" role="group">
          {order.map((key) => (
            <button
              aria-pressed={concept === key}
              key={key}
              onClick={() => {
                setConcept(key)
                if (key === "flow") simulate(returning)
                else setReplay((value) => value + 1)
              }}
              type="button"
            >
              {concepts[key].label}
            </button>
          ))}
        </div>
        <div
          aria-label="Device size"
          className="wl-segment wl-device-picker"
          role="group"
        >
          {(Object.keys(devices) as DeviceKey[]).map((key) => (
            <button
              aria-pressed={device === key}
              key={key}
              onClick={() => setDevice(key)}
              type="button"
            >
              {devices[key].label}
            </button>
          ))}
        </div>
        {concept === "flow" ? (
          <div aria-label="Launch" className="wl-segment" role="group">
            <button
              aria-pressed={!returning}
              onClick={() => simulate(false)}
              type="button"
            >
              First launch
            </button>
            <button
              aria-pressed={returning}
              onClick={() => simulate(true)}
              type="button"
            >
              Returning user
            </button>
          </div>
        ) : null}
        <div className="wl-segment">
          <button
            aria-label="Replay animation"
            onClick={() =>
              concept === "flow"
                ? simulate(returning)
                : setReplay((value) => value + 1)
            }
            type="button"
          >
            <RotateCcw aria-hidden="true" className="size-4" />
          </button>
        </div>
      </div>
      <p className="wl-note">{note}</p>

      <div
        className="wl-device"
        style={
          {
            "--wl-device-h": `${size.height}px`,
            "--wl-device-w": `${size.width}px`,
          } as CSSProperties
        }
      >
        <div
          className="wl-screen"
          style={
            onDark
              ? ({
                  "--wl-gesture-color": "rgba(15, 27, 61, 0.5)",
                  "--wl-status-color": "#ffffff",
                } as CSSProperties)
              : undefined
          }
        >
          <span aria-hidden="true" className="wl-camera" />
          <StatusBar />
          <div className="wl-app">
            <Component key={`${concept}-${replay}`} />
          </div>
          <span aria-hidden="true" className="wl-gesturebar" />
        </div>
      </div>
    </main>
  )
}
