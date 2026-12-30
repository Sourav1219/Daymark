"use client"

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react"
import Link from "next/link"
import { flushSync } from "react-dom"
import {
  ArrowBigUp,
  ArrowRight,
  Eye,
  EyeOff,
  LoaderCircle,
  LockKeyhole,
  Mail,
  UserRound,
} from "lucide-react"

import {
  loginAction,
  registerAction,
} from "@/features/authentication/application/actions"
import {
  type GoogleOAuthError,
  GoogleAuthButton,
} from "@/features/authentication/ui/google-auth-button"
import { SignUpHandoff } from "@/features/authentication/ui/sign-up-handoff"
import { EmailVerificationPanel } from "@/features/authentication/ui/email-verification-panel"
import { TurnstileWidget } from "@/features/authentication/ui/turnstile-widget"
import { useSilentCaptcha } from "@/features/authentication/ui/use-silent-captcha"
import { markEmailArrival } from "@/features/authentication/client/arrival-signal"
import { rememberRegistrationDraft } from "@/features/authentication/client/registration-draft"
import { useHydratedInput } from "@/features/authentication/ui/use-hydrated-input"
import type { AuthNotice } from "@/features/authentication/ui/auth-experience"

const loadingMessages = [
  "Verifying...",
  "Loading profile...",
  "Almost there...",
]

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u

const SHAKE_KEYFRAMES: Keyframe[] = [
  { transform: "translateX(0)" },
  { transform: "translateX(-8px)" },
  { transform: "translateX(7px)" },
  { transform: "translateX(-5px)" },
  { transform: "translateX(3px)" },
  { transform: "translateX(0)" },
]

type AuthFormProps = Readonly<{
  googleAuthConfigured: boolean
  /** Agreements already ticked on the welcome sheet; still editable here. */
  initialAgreements?:
    | Readonly<{
        privacyNoticeAcknowledged: boolean
        termsAccepted: boolean
      }>
    | undefined
  initialEmail?: string | undefined
  initialName?: string | undefined
  mode: "login" | "register"
  nextPath: string
  notice: AuthNotice
  oauthError: GoogleOAuthError
  onSwitchMode?: (mode: "login" | "register") => void
  skipEntranceAnimation?: boolean
}>

function FieldError({
  id,
  messages,
}: {
  id: string
  messages: readonly string[] | undefined
}) {
  const message = messages?.[0]

  if (!message) {
    return null
  }

  return (
    <p className="auth__field-error" id={id} role="alert">
      {message}
    </p>
  )
}

export function AuthForm({
  googleAuthConfigured,
  initialAgreements,
  initialEmail,
  initialName,
  mode,
  nextPath,
  notice,
  oauthError,
  onSwitchMode,
  skipEntranceAnimation = false,
}: AuthFormProps) {
  const registering = mode === "register"
  const [state, formAction, pending] = useActionState(
    registering ? registerAction : loginAction,
    null,
  )
  const [name, setName, nameRef] = useHydratedInput(initialName)
  const [email, setEmail, emailRef] = useHydratedInput(initialEmail)
  const [termsAccepted, setTermsAccepted] = useState(
    initialAgreements?.termsAccepted ?? false,
  )
  const [privacyNoticeAcknowledged, setPrivacyNoticeAcknowledged] = useState(
    initialAgreements?.privacyNoticeAcknowledged ?? false,
  )
  const [agreementReviewRequested, setAgreementReviewRequested] =
    useState(false)
  const agreementsRef = useRef<HTMLDivElement>(null)
  const termsCheckboxRef = useRef<HTMLInputElement>(null)
  const privacyCheckboxRef = useRef<HTMLInputElement>(null)
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [messageIndex, setMessageIndex] = useState(0)
  const [emailTouched, setEmailTouched] = useState(false)
  const [capsLockOn, setCapsLockOn] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  // Keep the submitted registration in this tab only until the mailbox is verified.
  const registration = useRef<FormData | null>(null)
  const captcha = useSilentCaptcha(formRef)
  const turnstileSiteKey = captcha.siteKey
  const awaitingCaptcha = captcha.awaiting
  const captchaNeedsClick = captcha.needsClick
  const serverFieldErrors =
    state && !state.ok ? state.error.fieldErrors : undefined
  const emailLooksInvalid =
    emailTouched && email.trim() !== "" && !EMAIL_PATTERN.test(email.trim())
  const fieldErrors = emailLooksInvalid
    ? {
        ...serverFieldErrors,
        email: ["Enter a valid email address, like name@example.com."],
      }
    : serverFieldErrors
  const noticeMessage =
    notice === "verification-error"
      ? "That verification request is invalid or expired. Request a new code below."
      : null
  const verificationEmail =
    registering && state?.ok && state.data.verificationRequired
      ? (state.data.email ?? email)
      : null
  const registrationAgreementsAccepted =
    termsAccepted && privacyNoticeAcknowledged
  const agreementPromptVisible =
    registering && agreementReviewRequested && !registrationAgreementsAccepted

  useEffect(() => {
    if (!pending) {
      return
    }

    const timer = window.setInterval(() => {
      setMessageIndex((index) => (index + 1) % loadingMessages.length)
    }, 700)

    return () => window.clearInterval(timer)
  }, [pending])

  // A gentle shake tells the visitor at a glance that sign-in failed.
  useEffect(() => {
    if (!state || state.ok || !formRef.current) return
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return
    formRef.current.animate?.(SHAKE_KEYFRAMES, {
      duration: 420,
      easing: "cubic-bezier(0.36, 0.07, 0.19, 0.97)",
    })
  }, [state])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    if (captcha.holdUntilVerified(event)) return
    setMessageIndex(0)
    registration.current = registering
      ? new FormData(event.currentTarget)
      : null
    if (!registering) markEmailArrival(event.currentTarget, "signin")
  }

  function trackCapsLock(event: KeyboardEvent<HTMLInputElement>) {
    setCapsLockOn(event.getModifierState?.("CapsLock") ?? false)
  }

  function keepDraft() {
    rememberRegistrationDraft({
      email,
      name,
      privacyNoticeAcknowledged,
      termsAccepted,
    })
  }

  // Google said this email has no account: sign-in hands over to sign-up,
  // and sign-up explains the one step left. Only when this form can switch.
  const googleSignupRequired =
    oauthError === "signup-required" && Boolean(onSwitchMode)
  const handingOff = googleSignupRequired && !registering
  const arrivedFromGoogle = googleSignupRequired && registering

  /**
   * Switching screens morphs them where the browser supports View
   * Transitions: the heading, Google button and footer glide to their new
   * places while the rest cross-fades. Otherwise the switch is instant.
   */
  function switchMode(nextMode: "login" | "register") {
    if (nextMode === "login") setAgreementReviewRequested(false)
    const apply = () => onSwitchMode?.(nextMode)
    const root = document.documentElement
    if (
      typeof document.startViewTransition !== "function" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      apply()
      return
    }
    root.dataset.authTransition = ""
    const transition = document.startViewTransition(() => flushSync(apply))
    void transition.finished.finally(() => {
      delete root.dataset.authTransition
    })
  }

  function requestRegistrationAgreementReview() {
    setAgreementReviewRequested(true)
    agreementsRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "center",
    })
    const firstUncheckedCheckbox = termsAccepted
      ? privacyCheckboxRef.current
      : termsCheckboxRef.current
    firstUncheckedCheckbox?.focus({ preventScroll: true })
  }

  if (verificationEmail) {
    return (
      <main className="auth" data-mode="verification">
        <div className="auth__inner auth__inner--verification">
          <EmailVerificationPanel
            email={verificationEmail}
            registration={registration}
            nextPath={nextPath}
            {...(onSwitchMode
              ? { onBackToSignIn: () => onSwitchMode("login") }
              : {})}
          />
        </div>
      </main>
    )
  }

  return (
    <main className="auth auth--split" data-mode={mode}>
      <div className="auth__shell">
        <div
          className={
            skipEntranceAnimation
              ? "auth__inner auth__inner--instant"
              : "auth__inner"
          }
        >
          <header className="auth__head">
            <h1 className="auth__title">
              {registering ? (
                <>
                  Create your <span>account</span>
                </>
              ) : (
                <>
                  Sign in to <span>Traketo</span>
                </>
              )}
            </h1>
            <p className="auth__subtitle">
              {registering
                ? "Plan your day and build a streak."
                : "Welcome back. Pick up where you left off."}
            </p>
          </header>

          {noticeMessage ? (
            <div className="auth__error" role="alert">
              {noticeMessage}
              {notice === "verification-error" ? (
                <Link className="auth__message-link" href="/verify-email">
                  Enter verification code
                </Link>
              ) : null}
            </div>
          ) : null}

          {arrivedFromGoogle ? (
            <p className="auth__context" role="status">
              That Google email isn&apos;t on Traketo yet. Accept the terms
              below, then sign up with Google to finish.
            </p>
          ) : null}

          <GoogleAuthButton
            configured={googleAuthConfigured}
            mode={registering ? "register" : "login"}
            nextPath={nextPath}
            oauthError={googleSignupRequired ? null : oauthError}
            registrationAllowed={registrationAgreementsAccepted}
            onRegistrationAgreementRequired={requestRegistrationAgreementReview}
          />

          {handingOff ? (
            <SignUpHandoff onContinue={() => switchMode("register")} />
          ) : null}

          <div className="auth__divider">
            <span>or continue with email</span>
          </div>

          <form
            action={formAction}
            className="auth__form"
            noValidate
            data-check={captcha.slot}
            onSubmit={handleSubmit}
            ref={formRef}
          >
            <input name="next" type="hidden" value={nextPath} />

            {registering ? (
              <div className="auth__field">
                <div className="auth__float">
                  <UserRound
                    className="auth__field-icon"
                    aria-hidden="true"
                    size={18}
                    strokeWidth={1.9}
                  />
                  <input
                    aria-describedby={
                      fieldErrors?.name ? "name-error" : undefined
                    }
                    aria-invalid={Boolean(fieldErrors?.name)}
                    autoComplete="name"
                    className="auth__input"
                    disabled={pending}
                    id="name"
                    maxLength={120}
                    name="name"
                    onChange={(event) => setName(event.target.value)}
                    placeholder=" "
                    ref={nameRef}
                    required
                    type="text"
                    value={name}
                  />
                  <label className="auth__label" htmlFor="name">
                    Name
                  </label>
                </div>
                <FieldError id="name-error" messages={fieldErrors?.name} />
              </div>
            ) : null}

            <div className="auth__field">
              <div className="auth__float">
                <Mail
                  className="auth__field-icon"
                  aria-hidden="true"
                  size={18}
                  strokeWidth={1.9}
                />
                <input
                  aria-describedby={
                    fieldErrors?.email ? "email-error" : undefined
                  }
                  aria-invalid={Boolean(fieldErrors?.email)}
                  autoCapitalize="none"
                  autoComplete="email"
                  className="auth__input"
                  disabled={pending}
                  id="email"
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
                <label className="auth__label" htmlFor="email">
                  Email
                </label>
              </div>
              <FieldError id="email-error" messages={fieldErrors?.email} />
            </div>

            <div className="auth__field">
              <div className="auth__float auth__password-input">
                <LockKeyhole
                  className="auth__field-icon"
                  aria-hidden="true"
                  size={18}
                  strokeWidth={1.9}
                />
                <input
                  aria-describedby={
                    [
                      fieldErrors?.password ? "password-error" : null,
                      registering ? "password-hint" : null,
                    ]
                      .filter(Boolean)
                      .join(" ") || undefined
                  }
                  aria-invalid={Boolean(fieldErrors?.password)}
                  autoComplete={
                    registering ? "new-password" : "current-password"
                  }
                  className="auth__input"
                  disabled={pending}
                  id="password"
                  maxLength={128}
                  minLength={registering ? 12 : undefined}
                  name="password"
                  onBlur={() => setCapsLockOn(false)}
                  onKeyDown={trackCapsLock}
                  onKeyUp={trackCapsLock}
                  placeholder=" "
                  required
                  type={passwordVisible ? "text" : "password"}
                />
                <label className="auth__label" htmlFor="password">
                  Password
                </label>
                <button
                  aria-controls="password"
                  aria-label={
                    passwordVisible ? "Hide password" : "Show password"
                  }
                  aria-pressed={passwordVisible}
                  className="auth__password-toggle"
                  disabled={pending}
                  onClick={() => setPasswordVisible((visible) => !visible)}
                  title={passwordVisible ? "Hide password" : "Show password"}
                  type="button"
                >
                  {passwordVisible ? (
                    <EyeOff aria-hidden="true" />
                  ) : (
                    <Eye aria-hidden="true" />
                  )}
                </button>
              </div>
              {capsLockOn ? (
                <p className="auth__caps" role="status">
                  <ArrowBigUp aria-hidden="true" />
                  Caps Lock is on
                </p>
              ) : null}
              {registering ? (
                <p className="auth__hint" id="password-hint">
                  Use at least 12 characters.
                </p>
              ) : null}
              <FieldError
                id="password-error"
                messages={fieldErrors?.password}
              />
              {!registering ? (
                <Link className="auth__forgot" href="/forgot-password">
                  Forgot password?
                </Link>
              ) : null}
            </div>

            {turnstileSiteKey ? (
              <TurnstileWidget
                {...captcha.widgetProps}
                resetSignal={state}
                siteKey={turnstileSiteKey}
              />
            ) : null}

            {registering ? (
              <div
                className={
                  agreementPromptVisible
                    ? "auth__agreements auth__agreements--error"
                    : "auth__agreements"
                }
                data-attention={
                  arrivedFromGoogle && !registrationAgreementsAccepted
                    ? ""
                    : undefined
                }
                ref={agreementsRef}
              >
                <label className="auth__agreement" htmlFor="termsAccepted">
                  <input
                    aria-describedby={
                      [
                        fieldErrors?.termsAccepted
                          ? "termsAccepted-error"
                          : null,
                        agreementPromptVisible
                          ? "registration-agreement-prompt"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    aria-invalid={Boolean(
                      fieldErrors?.termsAccepted || agreementPromptVisible,
                    )}
                    checked={termsAccepted}
                    disabled={pending}
                    id="termsAccepted"
                    name="termsAccepted"
                    onChange={(event) => {
                      const accepted = event.target.checked
                      setTermsAccepted(accepted)
                      if (accepted && privacyNoticeAcknowledged) {
                        setAgreementReviewRequested(false)
                      }
                    }}
                    ref={termsCheckboxRef}
                    required
                    type="checkbox"
                  />
                  <span>
                    I confirm I am 18 or older and accept the{" "}
                    <Link href="/terms" onNavigate={keepDraft}>
                      Terms of Service
                    </Link>
                    .
                  </span>
                </label>
                <FieldError
                  id="termsAccepted-error"
                  messages={fieldErrors?.termsAccepted}
                />

                <label
                  className="auth__agreement"
                  htmlFor="privacyNoticeAcknowledged"
                >
                  <input
                    aria-describedby={
                      [
                        fieldErrors?.privacyNoticeAcknowledged
                          ? "privacyNoticeAcknowledged-error"
                          : null,
                        agreementPromptVisible
                          ? "registration-agreement-prompt"
                          : null,
                      ]
                        .filter(Boolean)
                        .join(" ") || undefined
                    }
                    aria-invalid={Boolean(
                      fieldErrors?.privacyNoticeAcknowledged ||
                      agreementPromptVisible,
                    )}
                    checked={privacyNoticeAcknowledged}
                    disabled={pending}
                    id="privacyNoticeAcknowledged"
                    name="privacyNoticeAcknowledged"
                    onChange={(event) => {
                      const acknowledged = event.target.checked
                      setPrivacyNoticeAcknowledged(acknowledged)
                      if (acknowledged && termsAccepted) {
                        setAgreementReviewRequested(false)
                      }
                    }}
                    ref={privacyCheckboxRef}
                    required
                    type="checkbox"
                  />
                  <span>
                    I have read the{" "}
                    <Link href="/privacy" onNavigate={keepDraft}>
                      Privacy Notice
                    </Link>
                    , including how my account and task data are used.
                  </span>
                </label>
                <FieldError
                  id="privacyNoticeAcknowledged-error"
                  messages={fieldErrors?.privacyNoticeAcknowledged}
                />
                {agreementPromptVisible ? (
                  <p
                    className="auth__agreement-prompt"
                    id="registration-agreement-prompt"
                    role="alert"
                  >
                    Please review and accept the terms to continue.
                  </p>
                ) : null}
              </div>
            ) : null}

            {state ? (
              <div
                className={state.ok ? "auth__hint" : "auth__error"}
                role={state.ok ? "status" : "alert"}
              >
                {state.ok ? state.data.message : state.error.message}
              </div>
            ) : null}

            <button
              className="auth__submit"
              data-pending={pending || awaitingCaptcha || undefined}
              disabled={
                pending ||
                awaitingCaptcha ||
                (registering && !registrationAgreementsAccepted)
              }
              type="submit"
            >
              {pending || awaitingCaptcha ? (
                <>
                  {pending || !captchaNeedsClick ? (
                    <LoaderCircle
                      aria-hidden="true"
                      className="auth__spinner"
                    />
                  ) : null}
                  {pending
                    ? loadingMessages[messageIndex]
                    : captchaNeedsClick
                      ? "Complete the check above"
                      : "Verifying..."}
                </>
              ) : (
                <>
                  {registering ? "Create account" : "Sign in"}
                  <ArrowRight aria-hidden="true" size={18} strokeWidth={1.9} />
                </>
              )}
            </button>
          </form>

          <footer className="auth__footer">
            <p className="auth__switch">
              {registering ? "Already have an account?" : "New to Traketo?"}{" "}
              <button
                onClick={() => switchMode(registering ? "login" : "register")}
                type="button"
              >
                {registering ? "Sign in" : "Create an account"}
              </button>
            </p>
            {!registering ? (
              <p className="auth__help-footer">
                <span>Need help?</span>{" "}
                <Link className="auth__help-link" href="/contact">
                  Contact us
                </Link>
              </p>
            ) : null}
          </footer>
        </div>
      </div>
    </main>
  )
}
