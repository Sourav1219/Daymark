import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"

import SignOutPage from "./page"
import SignOutLoading from "./loading"

const clearOffline = vi.hoisted(() => vi.fn())
vi.mock("@/features/offline/storage/offline-database", () => ({
  clearPrivateOfflineData: clearOffline,
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}))

describe("SignOutPage", () => {
  it("renders the calm signed-out page by default and preserves a safe return path", async () => {
    render(
      await SignOutPage({
        searchParams: Promise.resolve({ next: "/profile" }),
      }),
    )

    expect(
      screen.getByRole("heading", {
        name: "You’re signed out",
      }),
    ).toBeInTheDocument()
    expect(screen.getAllByText(/tasks, streaks and progress/)).toHaveLength(1)
    expect(
      screen.getByRole("link", { name: "Switch account" }),
    ).toHaveAttribute("href", "/sign-in?mode=login&next=%2Fprofile")
    expect(
      screen.getByRole("link", { name: /Sign in again/iu }),
    ).toHaveAttribute("href", "/sign-in?mode=login&next=%2Fprofile")
  })

  it.each(["remote", "revoked"])("explains a %s sign-out", async (reason) => {
    render(await SignOutPage({ searchParams: Promise.resolve({ reason }) }))
    expect(
      screen.getByRole("heading", { name: "This device is signed out" }),
    ).toBeVisible()
    expect(screen.getByText(/from another session/)).toBeVisible()
  })

  it("distinguishes an expired session from a remote sign-out", async () => {
    render(
      await SignOutPage({
        searchParams: Promise.resolve({ reason: "expired" }),
      }),
    )
    expect(
      screen.getByRole("heading", { name: "Your session expired" }),
    ).toBeVisible()
    expect(screen.queryByText(/another session/)).toBeNull()
  })

  it("does not promise saved tasks after deletion", async () => {
    render(
      await SignOutPage({
        searchParams: Promise.resolve({ reason: "deleted" }),
      }),
    )
    expect(
      screen.getByRole("heading", { name: "Account deleted" }),
    ).toBeVisible()
    expect(screen.queryByText(/streaks/)).toBeNull()
    expect(
      screen.getByRole("link", { name: "Create a new account" }),
    ).toHaveAttribute("href", "/sign-up")
    expect(
      screen.getByRole("link", { name: /different account/ }),
    ).toHaveAttribute("href", "/sign-in")
    expect(clearOffline).not.toHaveBeenCalled()
  })

  it("keeps the layout in place until the sign-out state resolves", async () => {
    const { container, rerender } = render(<SignOutLoading />)
    const title = container.querySelector("#sign-out-title")
    expect(title?.parentElement).toHaveAttribute("inert")
    expect(screen.getByRole("main")).toHaveAttribute("aria-busy", "true")
    const layout = title?.parentElement?.className
    rerender(await SignOutPage({ searchParams: Promise.resolve({}) }))
    expect(screen.getByRole("heading").parentElement?.className).toBe(layout)
    expect(screen.getByRole("heading").parentElement).not.toHaveAttribute(
      "inert",
    )
  })

  it("does not accept an external return URL", async () => {
    render(
      await SignOutPage({
        searchParams: Promise.resolve({ next: "https://example.com" }),
      }),
    )

    expect(
      screen.getByRole("link", { name: /Sign in again/iu }),
    ).toHaveAttribute("href", "/sign-in?mode=login&next=%2Ftoday")
  })
})
