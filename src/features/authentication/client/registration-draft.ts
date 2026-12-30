"use client"

import { useSyncExternalStore } from "react"

import type { RegistrationAgreements } from "@/features/authentication/ui/welcome/welcome-sheet"

type RegistrationDraft = RegistrationAgreements &
  Readonly<{ name: string; email: string }>

const historyKey = "traketoRegistrationDraft"
let savedDraft: { entry: string; draft: RegistrationDraft } | null = null
let nextDraft = 0

export function rememberRegistrationDraft(draft: RegistrationDraft) {
  const entry = `${performance.timeOrigin}:${++nextDraft}`
  window.history.replaceState(
    { ...window.history.state, [historyKey]: entry },
    "",
  )
  savedDraft = { entry, draft }
}

function currentDraft() {
  return savedDraft && window.history.state?.[historyKey] === savedDraft.entry
    ? savedDraft.draft
    : null
}

function subscribe() {
  return () => {}
}

/** A draft lives in memory and is restored only for its registration history entry. */
export function useRegistrationDraft() {
  return useSyncExternalStore(subscribe, currentDraft, () => null)
}
