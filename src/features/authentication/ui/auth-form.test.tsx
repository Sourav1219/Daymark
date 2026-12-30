import { act, fireEvent, render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { AuthForm } from "./auth-form"
import { SIGN_UP_HANDOFF_MS } from "./sign-up-handoff"

const actions = vi.hoisted(() => ({
  loginAction: vi.fn(),
  registerAction: vi.fn(),
  resendVerificationAction: vi.fn(),
  verifyEmailCodeAction: vi.fn(),
}))

vi.mock("@/features/authentication/application/actions", () => actions)
vi.mock("@/features/authentication/ui/google-auth-button", () => ({
  GoogleAuthButton: ({
    mode,
    registrationAllowed,
    onRegistrationAgreementRequired,
  }: {
    mode: "continue" | "login" | "register"
    registrationAllowed?: boolean
    onRegistrationAgreementRequired?: () => void
  }) => (
    <button
      onClick={() => {
        if (mode === "register" && !registrationAllowed) {
          onRegistrationAgreementRequired?.()
        }
      }}
      type="button"
    >
      {mode === "register" ? "Sign up with Google" : "Sign in with Google"}
    </button>
  ),
}))

describe("AuthForm password visibility", () => {
  it("can render a direct sign-in without an entrance animation", () => {
    const { container } = render(
      <AuthForm
        googleAuthConfigured={false}
        mode="login"
        nextPath="/today"
        notice={null}
        oauthError={null}
        skipEntranceAnimation
      />,
    )

    expect(container.querySelector(".auth__inner")).toHaveClass(
      "auth__inner--instant",
    )
  })

  it.each(["login", "register"] as const)(
    "toggles the password without clearing it in %s mode",
    async (mode) => {
      const user = userEvent.setup()

      render(
        <AuthForm
          googleAuthConfigured={false}
          mode={mode}
          nextPath="/today"
          notice={null}
          oauthError={null}
        />,
      )

      const password = screen.getByLabelText("Password")
      expect(password).toHaveAttribute("type", "password")

      await user.type(password, "correct-horse-battery-staple")
      await user.click(screen.getByRole("button", { name: "Show password" }))

      expect(password).toHaveAttribute("type", "text")
      expect(password).toHaveValue("correct-horse-battery-staple")
      expect(
        screen.getByRole("button", { name: "Hide password" }),
      ).toHaveAttribute("aria-pressed", "true")

      await user.click(screen.getByRole("button", { name: "Hide password" }))

      expect(password).toHaveAttribute("type", "password")
      expect(password).toHaveValue("correct-horse-battery-staple")
    },
  )

  it("shows sign-in help and separate required registration agreements", async () => {
    const user = userEvent.setup()
    const { rerender } = render(
      <AuthForm
        googleAuthConfigured={false}
        mode="login"
        nextPath="/today"
        notice={null}
        oauthError={null}
      />,
    )

    expect(
      screen.getByText("Welcome back. Pick up where you left off."),
    ).toBeVisible()
    const contactLink = screen.getByRole("link", { name: /Contact us/i })
    expect(contactLink).toBeInTheDocument()
    expect(contactLink).toHaveAttribute("href", "/contact")
    expect(screen.queryByText(/Report a problem/i)).not.toBeInTheDocument()
    expect(screen.getByText(/Need help\?/i)).toBeInTheDocument()
    expect(
      screen.queryByText(/By creating an account, you agree to Traketo/i),
    ).not.toBeInTheDocument()
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument()

    rerender(
      <AuthForm
        googleAuthConfigured={false}
        mode="register"
        nextPath="/today"
        notice={null}
        oauthError={null}
      />,
    )

    expect(
      screen.queryByRole("link", { name: /Contact us/i }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText(/Need help\?/i)).not.toBeInTheDocument()
    expect(
      screen.queryByText(/Your data, in plain language/i),
    ).not.toBeInTheDocument()
    const terms = screen.getByRole("checkbox", {
      name: /I confirm I am 18 or older and accept the Terms of Service/i,
    })
    const privacy = screen.getByRole("checkbox", {
      name: /I have read the Privacy Notice/i,
    })
    const create = screen.getByRole("button", { name: "Create account" })
    const form = create.closest("form")

    expect(screen.getAllByRole("checkbox")).toHaveLength(2)
    expect(terms).toBeRequired()
    expect(privacy).toBeRequired()
    expect(form).toContainElement(terms)
    expect(form).toContainElement(privacy)
    expect(create).toBeDisabled()
    await user.click(
      screen.getByRole("button", { name: "Sign up with Google" }),
    )
    expect(terms).toHaveFocus()
    expect(
      screen.getByText("Please review and accept the terms to continue."),
    ).toBeVisible()
    expect(terms.closest(".auth__agreements")).toHaveClass(
      "auth__agreements--error",
    )
    await user.click(terms)
    expect(create).toBeDisabled()
    await user.click(privacy)
    expect(create).toBeEnabled()
    expect(
      screen.queryByText("Please review and accept the terms to continue."),
    ).not.toBeInTheDocument()
  })
})

describe("AuthForm inline feedback", () => {
  function renderLogin() {
    return render(
      <AuthForm
        googleAuthConfigured={false}
        mode="login"
        nextPath="/today"
        notice={null}
        oauthError={null}
      />,
    )
  }

  it("flags a malformed email once the field is left, and clears it when fixed", async () => {
    const user = userEvent.setup()
    renderLogin()

    const email = screen.getByLabelText("Email")
    await user.type(email, "alex@traketo")
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()

    await user.tab()
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Enter a valid email address",
    )
    expect(email).toHaveAttribute("aria-invalid", "true")

    await user.type(email, ".app")
    expect(screen.queryByRole("alert")).not.toBeInTheDocument()
    expect(email).toHaveAttribute("aria-invalid", "false")
  })

  it("warns while Caps Lock is on in the password field", async () => {
    const user = userEvent.setup()
    renderLogin()

    const password = screen.getByLabelText("Password", { exact: true })
    await user.click(password)
    password.dispatchEvent(
      new KeyboardEvent("keyup", {
        bubbles: true,
        key: "A",
        modifierCapsLock: true,
      }),
    )
    expect(await screen.findByText("Caps Lock is on")).toBeInTheDocument()

    await user.tab()
    expect(screen.queryByText("Caps Lock is on")).not.toBeInTheDocument()
  })
})

describe("AuthForm Google hand-off to sign-up", () => {
  function renderSignupRequired(mode: "login" | "register") {
    const onSwitchMode = vi.fn()
    render(
      <AuthForm
        googleAuthConfigured
        mode={mode}
        nextPath="/today"
        notice={null}
        oauthError="signup-required"
        onSwitchMode={onSwitchMode}
      />,
    )
    return onSwitchMode
  }

  it("explains the missing account and moves to sign-up by itself", () => {
    vi.useFakeTimers()
    try {
      const onSwitchMode = renderSignupRequired("login")

      expect(screen.getByRole("status")).toHaveTextContent(
        "No account for that Google email yet. Taking you to sign up…",
      )
      expect(onSwitchMode).not.toHaveBeenCalled()

      act(() => vi.advanceTimersByTime(SIGN_UP_HANDOFF_MS))
      expect(onSwitchMode).toHaveBeenCalledWith("register")
    } finally {
      vi.useRealTimers()
    }
  })

  it("stays on sign-in when asked, and still offers the way on", () => {
    vi.useFakeTimers()
    try {
      const onSwitchMode = renderSignupRequired("login")

      fireEvent.click(screen.getByRole("button", { name: "Stay" }))
      act(() => vi.advanceTimersByTime(SIGN_UP_HANDOFF_MS * 2))
      expect(onSwitchMode).not.toHaveBeenCalled()
      expect(screen.getByRole("status")).toHaveTextContent(
        "Create one to sign up with Google.",
      )

      fireEvent.click(screen.getByRole("button", { name: "Sign up instead" }))
      expect(onSwitchMode).toHaveBeenCalledWith("register")
    } finally {
      vi.useRealTimers()
    }
  })

  it("tells the visitor the one step left once on sign-up", () => {
    renderSignupRequired("register")

    expect(
      screen.getByText(/That Google email isn.t on Traketo yet/u),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Taking you to sign up/u)).not.toBeInTheDocument()
  })
})
