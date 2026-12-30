// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from "vitest"
import { headers } from "next/headers"

const {
  cookieStore,
  enforceRateLimit,
  findExistingAccount,
  withHealthyAuth,
  logger,
  logSecurityEvent,
  redirect,
  requestPasswordReset,
  resetPassword,
  sendVerificationOTP,
  signInEmail,
  signOut,
  signUpEmail,
  updateRegistrationAcceptance,
  verifyEmailOTP,
} = vi.hoisted(() => ({
  cookieStore: { set: vi.fn(), get: vi.fn() },
  enforceRateLimit: vi.fn(),
  findExistingAccount: vi.fn(),
  withHealthyAuth: vi.fn(),
  logger: { error: vi.fn(), warn: vi.fn() },
  logSecurityEvent: vi.fn(),
  redirect: vi.fn(),
  requestPasswordReset: vi.fn(),
  resetPassword: vi.fn(),
  sendVerificationOTP: vi.fn(),
  signInEmail: vi.fn(),
  signOut: vi.fn(),
  signUpEmail: vi.fn(),
  updateRegistrationAcceptance: vi.fn(),
  verifyEmailOTP: vi.fn(),
}))

vi.mock("better-auth/api", () => ({
  isAPIError: (error: unknown) =>
    Boolean(error && typeof error === "object" && "body" in error),
}))
vi.mock("next/headers", () => ({
  cookies: vi.fn().mockResolvedValue(cookieStore),
  headers: vi.fn().mockResolvedValue(new Headers()),
}))
vi.mock("next/navigation", () => ({ redirect }))
vi.mock("@/features/authentication/server/auth", () => ({ withHealthyAuth }))
vi.mock("@/lib/observability/logger", () => ({ logger, logSecurityEvent }))
vi.mock("@/lib/rate-limit/rate-limiter", () => ({ enforceRateLimit }))

import {
  loginAction,
  logoutAction,
  prepareGoogleRegistrationAction,
  registerAction,
  requestPasswordResetAction,
  resendVerificationAction,
  resetPasswordAction,
  verifyEmailCodeAction,
} from "@/features/authentication/application/actions"
import { deliverAuthenticationEmail } from "@/features/authentication/server/authentication-email-delivery"

const authenticationDatabase = {
  select: () => ({
    from: () => ({
      where: () => ({ limit: findExistingAccount }),
    }),
  }),
  update: () => ({
    set: (values: unknown) => ({
      where: () => updateRegistrationAcceptance(values),
    }),
  }),
}

function loginForm() {
  const form = new FormData()
  form.set("email", "person@example.test")
  form.set("password", "correct-horse-battery-staple")
  return form
}

function registrationForm() {
  const form = new FormData()
  form.set("email", "person@example.test")
  form.set("name", "Person")
  form.set("password", "correct-horse-battery-staple")
  form.set("privacyNoticeAcknowledged", "on")
  form.set("termsAccepted", "on")
  return form
}

async function register() {
  const result = registerAction(null, registrationForm())
  await vi.advanceTimersByTimeAsync(750)
  return result
}

describe("registerAction", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    enforceRateLimit.mockResolvedValue(null)
    findExistingAccount.mockResolvedValue([])
    withHealthyAuth.mockImplementation((scope) =>
      scope(
        { api: { sendVerificationOTP, signUpEmail } },
        authenticationDatabase,
      ),
    )
  })

  it("returns the same generic response for new and existing addresses", async () => {
    signUpEmail.mockResolvedValueOnce({ user: { id: "new-user" } })
    const created = await register()

    findExistingAccount.mockResolvedValueOnce([
      { emailVerified: false, id: "existing-user" },
    ])
    signUpEmail.mockResolvedValueOnce({ user: { id: "synthetic-user" } })
    const existing = await register()

    expect(existing).toEqual(created)
    expect(created).toEqual({
      data: {
        email: "person@example.test",
        message: "Enter the 6-digit code we sent to your inbox.",
        verificationRequired: true,
      },
      ok: true,
    })
    expect(redirect).not.toHaveBeenCalled()
    expect(sendVerificationOTP).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          email: "person@example.test",
          type: "email-verification",
        },
      }),
    )
    // Acceptance and credentials are updated only after mailbox verification.
    expect(updateRegistrationAcceptance).not.toHaveBeenCalled()
    expect(cookieStore.set).not.toHaveBeenCalled()
  })

  it("rejects registration when either required agreement is missing", async () => {
    const form = registrationForm()
    form.delete("privacyNoticeAcknowledged")

    await expect(registerAction(null, form)).resolves.toMatchObject({
      error: {
        code: "VALIDATION_ERROR",
        fieldErrors: { privacyNoticeAcknowledged: expect.any(Array) },
      },
      ok: false,
    })
    expect(signUpEmail).not.toHaveBeenCalled()
  })

  it("rejects registration without the combined age and terms confirmation", async () => {
    const form = registrationForm()
    form.delete("termsAccepted")

    await expect(registerAction(null, form)).resolves.toMatchObject({
      error: {
        code: "VALIDATION_ERROR",
        fieldErrors: {
          termsAccepted: [
            "Confirm you are 18 or older and accept the Terms of Service",
          ],
        },
      },
      ok: false,
    })
    expect(signUpEmail).not.toHaveBeenCalled()
  })

  it("does not resolve before the normalized response floor", async () => {
    signUpEmail.mockResolvedValue({ user: { id: "new-user" } })
    let settled = false
    const result = registerAction(null, registrationForm()).finally(() => {
      settled = true
    })

    await vi.advanceTimersByTimeAsync(749)
    expect(settled).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    await result
    expect(settled).toBe(true)
  })

  it("reports a swallowed verification-email delivery failure", async () => {
    signUpEmail.mockImplementationOnce(async () => {
      await deliverAuthenticationEmail(() =>
        Promise.reject(new Error("provider rejected message")),
      ).catch(() => undefined)
      return { user: { id: "new-user" } }
    })

    await expect(register()).resolves.toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message:
          "Email delivery is temporarily unavailable. Please try again shortly.",
      },
      ok: false,
    })
    expect(cookieStore.set).not.toHaveBeenCalled()
  })
})

describe("prepareGoogleRegistrationAction", () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it("stores only a short-lived, HTTP-only registration receipt", async () => {
    await expect(
      prepareGoogleRegistrationAction({
        privacyNoticeAcknowledged: true,
        termsAccepted: true,
      }),
    ).resolves.toEqual({ data: { ready: true }, ok: true })

    expect(cookieStore.set).toHaveBeenCalledWith(
      "traketo_registration_acceptance",
      expect.any(String),
      expect.objectContaining({ httpOnly: true, maxAge: 600, path: "/" }),
    )
    expect(cookieStore.set).not.toHaveBeenCalledWith(
      "traketo_cookie_consent",
      expect.anything(),
      expect.anything(),
    )
  })
})

describe("loginAction", () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    enforceRateLimit.mockResolvedValue(null)
    withHealthyAuth.mockImplementation((scope) =>
      scope({ api: { signInEmail } }),
    )
  })

  it("returns one neutral response for every authentication failure", async () => {
    signInEmail.mockRejectedValueOnce({
      body: { code: "INVALID_EMAIL_OR_PASSWORD" },
    })
    const invalidCredentials = await loginAction(null, loginForm())

    signInEmail.mockRejectedValueOnce({
      body: { code: "USER_BANNED" },
    })
    const disabledAccount = await loginAction(null, loginForm())

    expect(disabledAccount).toEqual(invalidCredentials)
    expect(invalidCredentials).toEqual({
      error: {
        code: "AUTHENTICATION_REQUIRED",
        message: "Sign-in was unsuccessful. Please try again.",
      },
      ok: false,
    })
    expect(redirect).not.toHaveBeenCalled()
  })

  it("forwards the Turnstile response to Better Auth", async () => {
    signInEmail.mockResolvedValueOnce({ user: { id: "verified-user" } })
    const form = loginForm()
    form.set("cf-turnstile-response", "verified-turnstile-token")

    await loginAction(null, form)

    const request = signInEmail.mock.calls[0]?.[0]
    expect(request?.headers).toBeInstanceOf(Headers)
  })
})

describe("logoutAction", () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    enforceRateLimit.mockResolvedValue(null)
    withHealthyAuth.mockImplementation((scope) => scope({ api: { signOut } }))
  })

  it("shows the dedicated signed-out screen after ending the session", async () => {
    vi.mocked(headers).mockResolvedValueOnce(
      new Headers({ cookie: "questly.session_token=active-session" }),
    )
    enforceRateLimit.mockResolvedValue({ success: false })
    signOut.mockResolvedValue(undefined)

    await logoutAction()

    expect(signOut).toHaveBeenCalledOnce()
    expect(enforceRateLimit).not.toHaveBeenCalled()
    expect(redirect).toHaveBeenLastCalledWith("/sign-out?next=%2Ftoday")
  })

  it("handles repeating sign-out without calling the session store again", async () => {
    await logoutAction()
    expect(signOut).not.toHaveBeenCalled()
    expect(redirect).toHaveBeenLastCalledWith("/sign-out?next=%2Ftoday")
  })
})

function emailForm() {
  const form = new FormData()
  form.set("email", "person@example.test")
  return form
}

async function finishNormalizedRequest<T>(request: Promise<T>) {
  await vi.advanceTimersByTimeAsync(750)
  return request
}

describe("account email requests", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    enforceRateLimit.mockResolvedValue(null)
    withHealthyAuth.mockImplementation((scope) =>
      scope({ api: { requestPasswordReset, sendVerificationOTP } }),
    )
  })

  it("reports infrastructure failure instead of claiming verification was sent", async () => {
    sendVerificationOTP.mockResolvedValueOnce({ status: true })
    const sent = await finishNormalizedRequest(
      resendVerificationAction(null, emailForm()),
    )
    sendVerificationOTP.mockRejectedValueOnce(new Error("provider down"))
    const failed = await finishNormalizedRequest(
      resendVerificationAction(null, emailForm()),
    )

    expect(failed).toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message:
          "Email delivery is temporarily unavailable. Please try again shortly.",
      },
      ok: false,
    })
    expect(sent).toEqual({
      data: {
        email: "person@example.test",
        message:
          "If this address has an unverified account, a new 6-digit code has been sent.",
        verificationRequired: true,
      },
      ok: true,
    })
  })

  it("returns a generic password-reset response for every address", async () => {
    requestPasswordReset.mockResolvedValue({ status: true })

    await expect(
      finishNormalizedRequest(requestPasswordResetAction(null, emailForm())),
    ).resolves.toEqual({
      data: {
        message:
          "If an eligible account exists, a password-reset link has been sent.",
      },
      ok: true,
    })
    expect(requestPasswordReset).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          email: "person@example.test",
          redirectTo: "/reset-password",
        },
      }),
    )
  })

  it("reports a password-reset delivery outage", async () => {
    requestPasswordReset.mockRejectedValue(new Error("provider down"))

    await expect(
      finishNormalizedRequest(requestPasswordResetAction(null, emailForm())),
    ).resolves.toEqual({
      error: {
        code: "INTERNAL_ERROR",
        message:
          "Email delivery is temporarily unavailable. Please try again shortly.",
      },
      ok: false,
    })
  })
})

describe("verifyEmailCodeAction", () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    enforceRateLimit.mockResolvedValue(null)
    withHealthyAuth.mockImplementation((scope) =>
      scope({ api: { verifyEmailOTP } }),
    )
  })

  it.each([null, "short", "password1234"])(
    "rejects a missing or weak standalone password before consuming the code",
    async (password) => {
      const form = emailForm()
      form.set("code", "123456")
      if (password) form.set("newPassword", password)
      await expect(verifyEmailCodeAction(null, form)).resolves.toMatchObject({
        ok: false,
        error: { code: "VALIDATION_ERROR" },
      })
      expect(verifyEmailOTP).not.toHaveBeenCalled()
      expect(redirect).not.toHaveBeenCalled()
    },
  )

  it("verifies a valid code and enters the requested app page", async () => {
    verifyEmailOTP.mockResolvedValue({ status: true })
    const form = emailForm()
    form.set("code", "123456")
    form.set("newPassword", "owner-chosen-password")
    form.set("next", "/quests")

    await verifyEmailCodeAction(null, form)

    expect(verifyEmailOTP).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { email: "person@example.test", otp: "123456" },
      }),
    )
    expect(cookieStore.set).not.toHaveBeenCalled()
    expect(redirect).toHaveBeenCalledWith("/quests")
  })

  it("returns one safe error for an invalid or expired code", async () => {
    verifyEmailOTP.mockRejectedValue({ body: { code: "INVALID_OTP" } })
    const form = emailForm()
    form.set("code", "123456")
    form.set("newPassword", "owner-chosen-password")

    await expect(verifyEmailCodeAction(null, form)).resolves.toMatchObject({
      error: {
        code: "AUTHENTICATION_REQUIRED",
        fieldErrors: { code: [expect.stringContaining("incorrect")] },
      },
      ok: false,
    })
    expect(redirect).not.toHaveBeenCalled()
  })
})

describe("resetPasswordAction", () => {
  beforeEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
    enforceRateLimit.mockResolvedValue(null)
    withHealthyAuth.mockImplementation((scope) =>
      scope({ api: { resetPassword } }),
    )
  })

  it("uses the one-time token and redirects after a successful reset", async () => {
    resetPassword.mockResolvedValue({ status: true })
    const form = new FormData()
    form.set("token", "one-time-reset-token-123456")
    form.set("newPassword", "correct-horse-battery-staple")
    form.set("confirmPassword", "correct-horse-battery-staple")

    const result = await resetPasswordAction(null, form)

    expect(resetPassword).toHaveBeenCalledWith(
      expect.objectContaining({
        body: {
          newPassword: "correct-horse-battery-staple",
          token: "one-time-reset-token-123456",
        },
      }),
    )
    expect(result).toEqual({
      data: { message: "Your password has been reset." },
      ok: true,
    })
    expect(redirect).not.toHaveBeenCalled()
  })

  it("does not expose why a reset token was rejected", async () => {
    resetPassword.mockRejectedValue(new Error("token consumed"))
    const form = new FormData()
    form.set("token", "one-time-reset-token-123456")
    form.set("newPassword", "correct-horse-battery-staple")
    form.set("confirmPassword", "correct-horse-battery-staple")

    await expect(resetPasswordAction(null, form)).resolves.toMatchObject({
      error: { code: "AUTHENTICATION_REQUIRED" },
      ok: false,
    })
  })
})
