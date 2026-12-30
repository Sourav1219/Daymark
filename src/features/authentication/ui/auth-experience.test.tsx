import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { AuthExperience } from "./auth-experience"

const formProps = vi.hoisted(() => ({ current: null as unknown }))

vi.mock("@/features/authentication/ui/auth-form", () => ({
  AuthForm: (props: { mode: string }) => {
    formProps.current = props
    return <p>auth form: {props.mode}</p>
  },
}))

vi.mock("@/features/authentication/application/actions", () => ({
  prepareGoogleRegistrationAction: vi.fn(),
}))

class ResizeObserverStub {
  observe() {}
  disconnect() {}
  unobserve() {}
}

function renderWelcome(offerIntro: boolean) {
  return render(
    <AuthExperience
      googleAuthConfigured
      initial="welcome"
      nextPath="/today"
      notice={null}
      oauthError={null}
      offerIntro={offerIntro}
    />,
  )
}

describe("AuthExperience welcome flow", () => {
  beforeEach(() => {
    formProps.current = null
    vi.stubGlobal("ResizeObserver", ResizeObserverStub)
    vi.stubGlobal(
      "matchMedia",
      vi.fn(() => ({
        addEventListener: vi.fn(),
        addListener: vi.fn(),
        matches: false,
        removeEventListener: vi.fn(),
        removeListener: vi.fn(),
      })),
    )
  })

  it("opens on the intro for a first visit, with sign-in one tap away", async () => {
    const user = userEvent.setup()
    renderWelcome(true)

    expect(
      screen.getByRole("heading", { level: 1, name: /Your day, made doable/ }),
    ).toBeInTheDocument()
    expect(screen.getByRole("button", { name: "Skip" })).toBeInTheDocument()

    await user.click(
      screen.getByRole("button", { name: "I already have an account" }),
    )
    expect(await screen.findByText("auth form: login")).toBeInTheDocument()
  })

  it("skipping the intro reveals the sign-up sheet", async () => {
    const user = userEvent.setup()
    renderWelcome(true)

    await user.click(screen.getByRole("button", { name: "Skip" }))

    expect(
      await screen.findByRole("heading", { name: "Create your account" }),
    ).toBeInTheDocument()
  })

  it("opens a returning visit on the sheet with support and no problem reporting", () => {
    renderWelcome(false)

    expect(
      screen.getByRole("heading", { name: "Welcome back" }),
    ).toBeInTheDocument()
    expect(screen.queryByText(/Report a problem/i)).not.toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: /Contact support/i }),
    ).toHaveAttribute("href", "/contact")
  })

  it("asks for both agreements before Google sign-up", async () => {
    const user = userEvent.setup()
    renderWelcome(false)

    await user.click(
      screen.getByRole("button", { name: /Sign up with Google/ }),
    )

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Tick both boxes to sign up with Google.",
    )
  })

  it("carries ticked agreements into the email registration form", async () => {
    const user = userEvent.setup()
    renderWelcome(false)

    await user.click(screen.getByLabelText(/I confirm I am 18 or older/))
    await user.click(screen.getByLabelText(/I have read the/))
    await user.click(screen.getByRole("button", { name: /Sign up with email/ }))

    expect(await screen.findByText("auth form: register")).toBeInTheDocument()
    await waitFor(() =>
      expect(formProps.current).toMatchObject({
        initialAgreements: {
          privacyNoticeAcknowledged: true,
          termsAccepted: true,
        },
      }),
    )
  })
})
