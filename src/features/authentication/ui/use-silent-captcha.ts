"use client"

import {
  useCallback,
  useEffect,
  useState,
  type FormEvent,
  type RefObject,
} from "react"

/**
 * The Cloudflare check as visitors see it on the auth screens: silent by
 * default ("interaction-only"), shown only when Cloudflare asks for a click.
 * The server still requires a valid token for every submission.
 *
 * A visitor may press submit before the silent check finishes; the form then
 * waits ("Verifying…") and submits itself once the token arrives.
 */
export function useSilentCaptcha(formRef: RefObject<HTMLFormElement | null>) {
  const siteKey =
    process.env.NEXT_PUBLIC_E2E_TEST_MODE === "true"
      ? ""
      : (process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "")
  const [verified, setVerified] = useState(!siteKey)
  const [awaiting, setAwaiting] = useState(false)
  const [needsClick, setNeedsClick] = useState(false)
  const [unavailable, setUnavailable] = useState(false)

  // Runs after commit, so the token is already in the hidden field.
  useEffect(() => {
    if (awaiting && verified) formRef.current?.requestSubmit()
  }, [awaiting, verified, formRef])

  // Stable identities matter: the widget resets (and drops its token)
  // whenever these callbacks change.
  const onVerifiedChange = useCallback((isVerified: boolean) => {
    setVerified(isVerified)
    if (isVerified) setUnavailable(false)
  }, [])

  const onUnavailable = useCallback(() => {
    setAwaiting(false)
    setUnavailable(true)
  }, [])

  /**
   * Call first in the form's onSubmit. Returns true when the submission was
   * held back to wait for the check; the caller should then stop.
   */
  function holdUntilVerified(event: FormEvent<HTMLFormElement>) {
    if (!verified) {
      event.preventDefault()
      setAwaiting(true)
      return true
    }
    setAwaiting(false)
    return false
  }

  return {
    awaiting,
    holdUntilVerified,
    needsClick,
    siteKey,
    /** For the form's data-check: whether the widget slot takes up room. */
    slot:
      needsClick || unavailable ? ("visible" as const) : ("hidden" as const),
    widgetProps: {
      appearance: "interaction-only" as const,
      onInteractionChange: setNeedsClick,
      onUnavailable,
      onVerifiedChange,
    },
  }
}
