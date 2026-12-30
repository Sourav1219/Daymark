import * as Sentry from "@sentry/nextjs"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

import { ReportProblemForm } from "./sentry-feedback-widget"

vi.mock("@sentry/nextjs", () => ({
  captureFeedback: vi.fn().mockResolvedValue("feedback-event"),
  init: vi.fn(),
}))

describe("ReportProblemForm", () => {
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it("renders the report page and sends feedback to Sentry", async () => {
    render(<ReportProblemForm />)

    expect(
      await screen.findByRole("heading", { name: "Report a problem" }),
    ).toBeVisible()

    fireEvent.change(screen.getByLabelText(/Email/), {
      target: { value: "ada@example.com" },
    })
    fireEvent.change(screen.getByLabelText(/What happened/), {
      target: { value: "The quest list did not update." },
    })
    fireEvent.click(screen.getByRole("button", { name: "Send report" }))

    await vi.waitFor(() => {
      expect(Sentry.captureFeedback).toHaveBeenCalledWith(
        expect.objectContaining({
          email: "ada@example.com",
          message: "The quest list did not update.",
          source: "user-feedback-widget",
        }),
      )
    })

    expect(
      await screen.findByRole("heading", { name: "Thanks for the heads-up" }),
    ).toBeVisible()
  })

  it("keeps a draft after failure and retries with the selected category", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {})
    try {
      vi.mocked(Sentry.captureFeedback).mockImplementationOnce(() => {
        throw new Error("Offline")
      })
      render(<ReportProblemForm />)

      const send = await screen.findByRole("button", { name: "Send report" })
      expect(send).toBeDisabled()
      fireEvent.click(screen.getByRole("button", { name: "Suggestion" }))
      const field = screen.getByLabelText("Your idea")
      fireEvent.change(field, { target: { value: "  " } })
      expect(send).toBeDisabled()
      fireEvent.change(field, { target: { value: "Add a shortcut" } })
      fireEvent.click(send)
      expect(await screen.findByRole("alert")).toBeVisible()
      expect(field).toHaveValue("Add a shortcut")
      fireEvent.click(send)
      expect(await screen.findByRole("link", { name: "Done" })).toBeVisible()
      expect(Sentry.captureFeedback).toHaveBeenLastCalledWith(
        expect.objectContaining({
          message: "Add a shortcut",
          tags: expect.objectContaining({ category: "idea" }),
        }),
      )
    } finally {
      log.mockRestore()
    }
  })
  it("is a page with a direct return link to Profile", () => {
    render(<ReportProblemForm />)
    expect(screen.queryByRole("dialog")).toBeNull()
    expect(
      screen.getByRole("link", { name: "Back to Profile" }),
    ).toHaveAttribute("href", "/profile")
  })
})
