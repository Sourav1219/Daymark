"use client"

import { lazy, Suspense, useEffect, useState, type ComponentProps } from "react"

import { useRegistrationDraft } from "@/features/authentication/client/registration-draft"
import type { GoogleOAuthError } from "@/features/authentication/ui/google-auth-button"
import { WelcomeFlow } from "@/features/authentication/ui/welcome/welcome-flow"
import type { RegistrationAgreements } from "@/features/authentication/ui/welcome/welcome-sheet"

// The server can render the form before its lazy client chunk arrives.
// Include the styles in the initial page so the first paint has the right size.
import "@/app/styles/sign-in-register-forms.css"

let authFormPromise: Promise<{
  default: typeof import("@/features/authentication/ui/auth-form").AuthForm
}> | null = null

const loadAuthForm = () => {
  authFormPromise ??= import("@/features/authentication/ui/auth-form").then(
    (mod) => ({ default: mod.AuthForm }),
  )

  return authFormPromise
}

const AuthForm = lazy(loadAuthForm)

function AuthFormLoading({
  mode,
}: Pick<ComponentProps<typeof AuthForm>, "mode">) {
  return (
    <main
      className="auth auth--split"
      data-mode={mode}
      aria-busy="true"
      aria-label={mode === "login" ? "Loading sign in" : "Loading registration"}
    >
      <div className="auth__shell" />
    </main>
  )
}

function DeferredAuthForm(props: ComponentProps<typeof AuthForm>) {
  return (
    <Suspense fallback={<AuthFormLoading mode={props.mode} />}>
      <AuthForm {...props} />
    </Suspense>
  )
}

type AuthMode = "welcome" | "login" | "register"
export type AuthNotice = "verification-error" | null

type AuthExperienceProps = Readonly<{
  currentUser?: { name: string } | null
  googleAuthConfigured: boolean
  initial: AuthMode
  nextPath: string
  /** Show the first-launch intro (false when the visit is clearly a return). */
  offerIntro?: boolean
  notice: AuthNotice
  oauthError: GoogleOAuthError
  skipEntranceAnimation?: boolean
}>

/**
 * Auth entry point.
 *
 * `/sign-in` opens on the welcome flow (the app's front door: first-launch
 * intro, then the sign-in sheet); `/sign-up` opens directly on the
 * registration form. From the welcome, sign-in and email sign-up reveal the
 * existing forms; Google sign-up runs from the sheet itself.
 */
export function AuthExperience({
  currentUser,
  googleAuthConfigured,
  initial,
  nextPath,
  notice,
  oauthError,
  offerIntro = true,
  skipEntranceAnimation = false,
}: AuthExperienceProps) {
  const [selectedMode, setMode] = useState<AuthMode | null>(null)
  const registrationDraft = useRegistrationDraft()
  const mode = selectedMode ?? (registrationDraft ? "register" : initial)
  // The Google result from the URL applies to the screen it landed on (and
  // the sign-up it hands over to). Back on sign-in it is spent, so returning
  // there does not start the hand-off again.
  const [googleError, setGoogleError] = useState(oauthError)

  function changeMode(nextMode: Exclude<AuthMode, "welcome">) {
    if (nextMode === "login") setGoogleError(null)
    setMode(nextMode)
  }
  const [initialAgreements, setInitialAgreements] =
    useState<RegistrationAgreements | null>(null)

  // Fetch the forms while the visitor reads the welcome, so the next screen
  // opens instantly.
  useEffect(() => {
    if (mode !== "welcome") return
    const idle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback(() => void loadAuthForm())
        : window.setTimeout(() => void loadAuthForm(), 1200)
    return () => {
      if (typeof window.cancelIdleCallback === "function") {
        window.cancelIdleCallback(idle)
      } else {
        window.clearTimeout(idle)
      }
    }
  }, [mode])

  function showAuthForm(nextMode: Exclude<AuthMode, "welcome">) {
    void loadAuthForm().then(() => setMode(nextMode))
  }

  if (mode === "login") {
    return (
      <DeferredAuthForm
        googleAuthConfigured={googleAuthConfigured}
        key="login"
        mode="login"
        nextPath={nextPath}
        notice={notice}
        oauthError={googleError}
        onSwitchMode={changeMode}
        skipEntranceAnimation={skipEntranceAnimation}
      />
    )
  }

  if (mode === "register") {
    return (
      <DeferredAuthForm
        googleAuthConfigured={googleAuthConfigured}
        initialEmail={registrationDraft?.email}
        initialName={registrationDraft?.name}
        initialAgreements={registrationDraft ?? initialAgreements ?? undefined}
        key="register"
        mode="register"
        nextPath={nextPath}
        notice={notice}
        oauthError={googleError}
        onSwitchMode={changeMode}
        skipEntranceAnimation={skipEntranceAnimation}
      />
    )
  }

  return (
    <WelcomeFlow
      currentUser={currentUser}
      googleAuthConfigured={googleAuthConfigured}
      nextPath={nextPath}
      oauthError={oauthError}
      offerIntro={offerIntro}
      onSignIn={() => showAuthForm("login")}
      onSignUp={(agreements) => {
        setInitialAgreements(agreements)
        showAuthForm("register")
      }}
    />
  )
}
