"use client"

import Link from "next/link"
import { ArrowLeft, ArrowRight, LoaderCircle, Mail } from "lucide-react"
import { useActionState, useCallback, useRef, useState } from "react"

import {
  requestPasswordResetAction,
  resendVerificationAction,
} from "@/features/authentication/application/actions"
import { EmailVerificationPanel } from "@/features/authentication/ui/email-verification-panel"
import { AuthSuccessPopup } from "@/features/authentication/ui/auth-success-popup"
import { TurnstileWidget } from "@/features/authentication/ui/turnstile-widget"
import { useSilentCaptcha } from "@/features/authentication/ui/use-silent-captcha"
import { useHydratedInput } from "@/features/authentication/ui/use-hydrated-input"
import "@/app/styles/sign-in-register-forms.css"

type AccountEmailFormProps = Readonly<{
  mode: "password-reset" | "verification"
}>

export function AccountEmailForm({ mode }: AccountEmailFormProps) {
  const verification = mode === "verification"

  if (verification) {
    return <VerificationRequestFlow />
  }

  return <PasswordResetRequest />
}

function VerificationRequestFlow() {
  const [flowKey, setFlowKey] = useState(0)

  return (
    <VerificationRequestStep
      key={flowKey}
      onStartOver={() => setFlowKey((current) => current + 1)}
    />
  )
}

function VerificationRequestStep({
  onStartOver,
}: Readonly<{ onStartOver: () => void }>) {
  const [email, setEmail, emailRef] = useHydratedInput()
  const [state, action, pending] = useActionState(
    resendVerificationAction,
    null,
  )
  const emailErrors =
    state && !state.ok ? state.error.fieldErrors?.email : undefined

  if (state?.ok && state.data.verificationRequired) {
    return (
      <main className="auth" data-mode="verification">
        <div className="auth__inner auth__inner--verification">
          <EmailVerificationPanel
            email={state.data.email ?? email}
            onUseAnotherEmail={onStartOver}
          />
        </div>
      </main>
    )
  }

  return (
    <main className="auth" data-mode="verification-request">
      <div className="auth__inner auth__inner--verification-request">
        <div className="verification-request__icon" aria-hidden="true">
          <Mail />
        </div>
        <div className="auth__head verification-request__heading">
          <p className="verification__eyebrow">Email verification</p>
          <h1 className="auth__title">
            Get a fresh <span>code.</span>
          </h1>
          <h2 className="auth__subtitle">
            Enter the email you registered with. If the account is eligible,
            we’ll send a new 6-digit code.
          </h2>
        </div>

        <form action={action} className="auth__form" noValidate>
          <div className="auth__field">
            <label className="auth__label" htmlFor="recovery-email">
              Email
            </label>
            <input
              aria-describedby={
                emailErrors ? "recovery-email-error" : undefined
              }
              aria-invalid={Boolean(emailErrors)}
              autoCapitalize="none"
              autoComplete="email"
              className="auth__input"
              disabled={pending}
              id="recovery-email"
              inputMode="email"
              maxLength={320}
              name="email"
              onChange={(event) => setEmail(event.target.value)}
              placeholder="you@example.com"
              ref={emailRef}
              required
              type="email"
              value={email}
            />
            {emailErrors?.[0] ? (
              <p
                className="auth__field-error"
                id="recovery-email-error"
                role="alert"
              >
                {emailErrors[0]}
              </p>
            ) : null}
          </div>

          {state && !state.ok ? (
            <div className="auth__error" role="alert">
              {state.error.message}
            </div>
          ) : null}

          <button className="auth__submit" disabled={pending} type="submit">
            {pending ? "Sending…" : "Send verification code"}
          </button>
        </form>

        <Link className="auth__back-link" href="/sign-in">
          Back to sign in
        </Link>
      </div>
    </main>
  )
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u

function PasswordResetRequest() {
  const [state, action, pending] = useActionState(
    requestPasswordResetAction,
    null,
  )
  const [email, setEmail, emailRef] = useHydratedInput()
  const [emailTouched, setEmailTouched] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const captcha = useSilentCaptcha(formRef)
  const serverEmailErrors =
    state && !state.ok ? state.error.fieldErrors?.email : undefined
  const emailLooksInvalid =
    emailTouched && email.trim() !== "" && !EMAIL_PATTERN.test(email.trim())
  const emailError = emailLooksInvalid
    ? "Enter a valid email address, like name@example.com."
    : serverEmailErrors?.[0]
  const [dismissedSuccess, setDismissedSuccess] = useState<typeof state>(null)
  const dismissSuccess = useCallback(() => setDismissedSuccess(state), [state])
  const successVisible = state?.ok && state !== dismissedSuccess
  const busy = pending || captcha.awaiting

  return (
    <main className="auth auth--split" data-mode="recovery">
      <div className="auth__shell">
        <div className="auth__inner">
          <Link className="auth__back" href="/sign-in?mode=login">
            <ArrowLeft aria-hidden="true" />
            Back to sign in
          </Link>

          <header className="auth__head">
            <h1 className="auth__title">
              Forgot your <span>password?</span>
            </h1>
            <p className="auth__subtitle">
              Enter your Traketo email to get a password reset link.
            </p>
          </header>

          <form
            action={action}
            className="auth__form"
            data-check={captcha.slot}
            noValidate
            onSubmit={(event) => captcha.holdUntilVerified(event)}
            ref={formRef}
          >
            <div className="auth__field">
              <div className="auth__float">
                <Mail
                  aria-hidden="true"
                  className="auth__field-icon"
                  size={18}
                  strokeWidth={1.9}
                />
                <input
                  aria-describedby={
                    emailError ? "recovery-email-error" : undefined
                  }
                  aria-invalid={Boolean(emailError)}
                  autoCapitalize="none"
                  autoComplete="email"
                  className="auth__input"
                  disabled={pending}
                  id="recovery-email"
                  inputMode="email"
                  maxLength={320}
                  name="email"
                  onBlur={() => setEmailTouched(true)}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder=" "
                  ref={emailRef}
                  required
                  type="email"
                  value={email}
                />
                <label className="auth__label" htmlFor="recovery-email">
                  Email
                </label>
              </div>
              {emailError ? (
                <p
                  className="auth__field-error"
                  id="recovery-email-error"
                  role="alert"
                >
                  {emailError}
                </p>
              ) : null}
            </div>

            {captcha.siteKey ? (
              <TurnstileWidget
                {...captcha.widgetProps}
                resetSignal={state}
                siteKey={captcha.siteKey}
              />
            ) : null}

            {state && !state.ok ? (
              <div className="auth__error" role="alert">
                {state.error.message}
              </div>
            ) : null}

            <button
              className="auth__submit"
              data-pending={busy || undefined}
              disabled={busy}
              type="submit"
            >
              {busy ? (
                <>
                  {pending || !captcha.needsClick ? (
                    <LoaderCircle
                      aria-hidden="true"
                      className="auth__spinner"
                    />
                  ) : null}
                  {pending
                    ? "Sending…"
                    : captcha.needsClick
                      ? "Complete the check above"
                      : "Verifying…"}
                </>
              ) : (
                <>
                  Send reset link{" "}
                  <ArrowRight aria-hidden="true" size={18} strokeWidth={1.9} />
                </>
              )}
            </button>
          </form>

          {state?.ok && (
            <p className="auth__note">
              No email yet? Check your spam folder or try again in a minute.
            </p>
          )}

          <footer className="auth__footer">
            <p className="auth__help-footer">
              <span>Need help?</span>{" "}
              <Link className="auth__help-link" href="/contact">
                Contact us
              </Link>
            </p>
          </footer>
        </div>
      </div>
      {state?.ok && successVisible ? (
        <AuthSuccessPopup kind="reset-link" onDismiss={dismissSuccess} />
      ) : null}
    </main>
  )
}
