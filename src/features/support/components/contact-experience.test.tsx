import { render, screen, waitFor } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { describe, expect, it, vi } from "vitest"

import { ContactExperience } from "./contact-experience"

const mocks = vi.hoisted(() => ({ send: vi.fn() }))

vi.mock("@/features/support/application/contact-actions", () => ({
  sendContactMessageAction: mocks.send,
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}))

describe("ContactExperience", () => {
  it("renders name and email inputs prefilled when user info is supplied", () => {
    render(
      <ContactExperience
        initialEmail="user@example.com"
        initialName="Alice Doe"
      />,
    )

    expect(screen.queryByText("Verified Account")).not.toBeInTheDocument()
    expect(screen.getByPlaceholderText("What should we call you?")).toHaveValue(
      "Alice Doe",
    )
    expect(screen.getByPlaceholderText("Where should we reply?")).toHaveValue(
      "user@example.com",
    )
  })

  it("renders name and email inputs when user is anonymous", () => {
    render(<ContactExperience />)

    expect(
      screen.getByPlaceholderText("What should we call you?"),
    ).toBeInTheDocument()
    expect(
      screen.getByPlaceholderText("Where should we reply?"),
    ).toBeInTheDocument()
  })

  it("dynamically shows support@traketo.com for product and privacy@traketo.com for privacy", async () => {
    const user = userEvent.setup()
    render(<ContactExperience />)

    // Default topic is "account" -> support@traketo.com
    expect(screen.getByText("support@traketo.com")).toBeInTheDocument()

    // Select Privacy
    await user.click(screen.getByRole("button", { name: /privacy/i }))
    expect(screen.getByRole("button", { name: /privacy/i })).toHaveAttribute(
      "aria-pressed",
      "true",
    )

    expect(screen.getByText("privacy@traketo.com")).toBeInTheDocument()
  })

  it("copies email address to clipboard on button click", async () => {
    const user = userEvent.setup()
    const writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: writeTextMock },
      writable: true,
    })

    render(<ContactExperience />)

    const copyBtn = screen.getByRole("button", { name: /Copy email/i })
    await user.click(copyBtn)

    expect(writeTextMock).toHaveBeenCalledWith("support@traketo.com")
    expect(screen.getByText("Copied")).toBeInTheDocument()
  })

  it("requires ten non-padding message characters before sending", async () => {
    const user = userEvent.setup()
    render(
      <ContactExperience initialName="Ada" initialEmail="ada@example.com" />,
    )
    const send = screen.getByRole("button", { name: /send message/i })
    const input = screen.getByLabelText("Message")
    await user.type(input, "   Too short")
    expect(send).toBeDisabled()
    await user.type(input, "!")
    expect(send).toBeEnabled()
  })

  async function fillAndSubmit() {
    const user = userEvent.setup()
    render(<ContactExperience />)
    await user.type(
      screen.getByPlaceholderText("What should we call you?"),
      "Ada",
    )
    await user.type(
      screen.getByPlaceholderText("Where should we reply?"),
      "ada@example.com",
    )
    await user.type(
      screen.getByPlaceholderText(/Share the details/),
      "My timer stopped after I switched tabs.",
    )
    await user.click(screen.getByRole("button", { name: /send message/i }))
  }

  it("sends the message through the server and confirms it", async () => {
    mocks.send.mockResolvedValue({ data: { sent: true }, ok: true })
    await fillAndSubmit()

    expect(await screen.findByRole("status")).toHaveTextContent(/message sent/i)
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({
        email: "ada@example.com",
        name: "Ada",
        topic: "account",
        website: "",
      }),
    )
    expect(screen.getByPlaceholderText(/Share the details/)).toHaveValue("")
  })

  it("shows the server's error and keeps the message", async () => {
    mocks.send.mockResolvedValue({
      error: { code: "RATE_LIMITED", message: "Too many messages." },
      ok: false,
    })
    await fillAndSubmit()

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Too many messages.",
    )
    expect(screen.getByPlaceholderText(/Share the details/)).toHaveValue(
      "My timer stopped after I switched tabs.",
    )
  })

  it("opens the mail app only when server email is unavailable", async () => {
    const assign = vi.fn()
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, assign },
    })
    mocks.send.mockResolvedValue({
      error: { code: "STORAGE_UNAVAILABLE", message: "unavailable" },
      ok: false,
    })
    await fillAndSubmit()

    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith(
        expect.stringMatching(/^mailto:support@traketo\.com\?subject=/),
      ),
    )
  })
})
