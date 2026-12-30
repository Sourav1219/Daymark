import { render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import { AboutContent } from "./about-content"

const backHrefState = vi.hoisted(() => ({ href: "/sign-in" }))

vi.mock("@/components/legal/legal-shell-context", () => ({
  useLegalBackHref: () => backHrefState.href,
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}))

describe("AboutContent", () => {
  it("shows one page title and the Traketo mascot", () => {
    backHrefState.href = "/sign-in"
    render(<AboutContent />)

    expect(
      screen.getByRole("heading", { name: "A calmer way to make progress." }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("heading", { level: 1, name: "About Traketo" }),
    ).toBeInTheDocument()
    expect(
      screen.getByRole("img", { name: "Traketo fox illustration" }),
    ).toBeInTheDocument()
  })

  it("shows each feature once", () => {
    render(<AboutContent />)
    const features = within(
      screen.getByRole("region", { name: "Core features" }),
    )
    expect(features.getAllByRole("listitem")).toHaveLength(6)
    for (const name of [
      "Daily tasks",
      "Focus timer",
      "Reminders",
      "Shared study",
      "Offline access",
      "Privacy",
    ]) {
      expect(features.getByRole("heading", { name })).toBeInTheDocument()
    }
  })

  it("keeps the icon attribution and license", () => {
    render(<AboutContent />)
    expect(screen.getByRole("link", { name: "Solar" })).toHaveAttribute(
      "href",
      "https://www.figma.com/community/file/1166831539721848736",
    )
    expect(screen.getByRole("link", { name: "CC BY 4.0" })).toHaveAttribute(
      "href",
      "https://creativecommons.org/licenses/by/4.0/",
    )
  })

  it("renders the footer navigation links for public page crawling and navigation", () => {
    backHrefState.href = "/sign-in"
    render(<AboutContent />)

    expect(screen.getByRole("link", { name: /get started/i })).toHaveAttribute(
      "href",
      "/sign-up",
    )
    expect(screen.getByRole("link", { name: /contact us/i })).toHaveAttribute(
      "href",
      "/contact",
    )
    expect(screen.getByRole("link", { name: "Terms" })).toHaveAttribute(
      "href",
      "/terms",
    )
    expect(screen.getByRole("link", { name: "Privacy" })).toHaveAttribute(
      "href",
      "/privacy",
    )
  })
})
