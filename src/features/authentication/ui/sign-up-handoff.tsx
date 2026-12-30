"use client"

import { useEffect, useRef, useState } from "react"

/** How long the visitor can read the note (or stay) before moving on. */
export const SIGN_UP_HANDOFF_MS = 2600

/**
 * Shown on the sign-in screen after Google reports an email with no Traketo
 * account. Instead of a dead-end error it explains what happened and moves
 * the visitor to sign-up by itself, with a thin line drawing the countdown.
 * "Stay" cancels the move; the visitor can still go on from here.
 */
export function SignUpHandoff({
  onContinue,
}: Readonly<{ onContinue: () => void }>) {
  const [stayed, setStayed] = useState(false)
  // Keep the latest callback without restarting the countdown on re-render.
  const continueRef = useRef(onContinue)
  useEffect(() => {
    continueRef.current = onContinue
  })

  useEffect(() => {
    if (stayed) return
    const timer = window.setTimeout(
      () => continueRef.current(),
      SIGN_UP_HANDOFF_MS,
    )
    return () => window.clearTimeout(timer)
  }, [stayed])

  return (
    <div
      className="auth__handoff"
      data-state={stayed ? "stayed" : "leaving"}
      role="status"
    >
      <p className="auth__handoff-text">
        <strong>No account for that Google email yet.</strong>{" "}
        {stayed
          ? "Create one to sign up with Google."
          : "Taking you to sign up…"}
      </p>
      <button
        className="auth__handoff-action"
        onClick={stayed ? onContinue : () => setStayed(true)}
        type="button"
      >
        {stayed ? "Sign up instead" : "Stay"}
      </button>
      {stayed ? null : (
        <span
          aria-hidden="true"
          className="auth__handoff-progress"
          style={{ animationDuration: `${SIGN_UP_HANDOFF_MS}ms` }}
        />
      )}
    </div>
  )
}
