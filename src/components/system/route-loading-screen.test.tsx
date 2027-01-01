import { render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

import LegalLoading from "@/app/(legal)/loading"
import { RouteLoadingScreen } from "./route-loading-screen"

const navigationState = vi.hoisted(() => ({ pathname: "/quests" }))

vi.mock("next/navigation", () => ({
  usePathname: () => navigationState.pathname,
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ back: vi.fn() }),
}))

describe("RouteLoadingScreen", () => {
  beforeEach(() => {
    navigationState.pathname = "/quests"
  })

  it("keeps the shared Contact fallback inside the device frame", () => {
    navigationState.pathname = "/contact"
    render(<LegalLoading />)
    const loading = screen.getByRole("status", { name: "Loading Contact us" })
    expect(loading.closest(".device-frame.contact-frame")).toBeInTheDocument()
  })

  it.each(["/quests", "/gates", "/cleared", "/app/workspaces/workspace-1"])(
    "uses Home while redirecting %s",
    (path) => {
      navigationState.pathname = path
      render(<RouteLoadingScreen />)
      expect(
        screen.getByRole("status", { name: "Loading your day" }),
      ).toBeVisible()
      expect(screen.queryByText("New task")).not.toBeInTheDocument()
    },
  )

  it("renders destination-specific raw content for Progress", () => {
    navigationState.pathname = "/progress"

    render(<RouteLoadingScreen />)

    expect(
      screen.getByRole("status", { name: "Loading Progress" }),
    ).toBeVisible()
    expect(screen.getByText("This week")).toBeVisible()
    expect(screen.getByRole("link", { name: "Progress" })).toHaveAttribute(
      "aria-current",
      "page",
    )
  })

  it.each([
    ["/timer", "Loading Timer", ".tp-ring"],
    ["/progress", "Loading Progress", ".pg-level"],
    ["/profile", "Loading Profile", ".pf-me"],
    ["/settings", "Loading Profile", ".pf-me"],
    ["/contact", "Loading Contact us", ".contact-form"],
    ["/about", "Loading About Traketo", ".about-features-section"],
    ["/privacy", "Loading Privacy and Data Centre", ".policy-list"],
    ["/terms", "Loading Terms of Service", ".terms-pillars-banner"],
    [
      "/settings/privacy-data",
      "Loading Privacy and Data Centre",
      ".policy-list",
    ],
  ])(
    "keeps the %s fallback on the destination page geometry",
    (pathname, accessibleName, productionSelector) => {
      navigationState.pathname = pathname

      const { container } = render(<RouteLoadingScreen />)

      expect(screen.getByRole("status", { name: accessibleName })).toBeVisible()
      expect(container.querySelector(productionSelector)).toBeInTheDocument()
      expect(container.querySelector(".exact-route-loading")).toBeVisible()
    },
  )

  it.each([
    ["policy", "Privacy policy", ".policy-list details", 11],
    ["inventory", "Data inventory", ".privacy-inventory-card", 5],
    ["consent", "Consent & records", ".consent-options > *", 2],
    ["rights", "Privacy requests", ".privacy-form-group", 3],
  ] as const)(
    "matches the %s tab while loading",
    (tab, title, selector, count) => {
      navigationState.pathname = "/privacy/" + tab
      const { container } = render(<RouteLoadingScreen />)
      expect(
        screen.getByRole("status", { name: "Loading " + title }),
      ).toBeVisible()
      expect(container.querySelector(".privacy-centre-frame")).toHaveAttribute(
        "inert",
      )
      expect(container.querySelector("h1")).toHaveTextContent(title)
      expect(
        container.querySelector(".privacy-centre-tabs [aria-current]"),
      ).toHaveAttribute("href", navigationState.pathname)
      expect(container.querySelectorAll(selector)).toHaveLength(count)
    },
  )

  it("never shows the old creation screen on a redirect", () => {
    const { container } = render(<RouteLoadingScreen />)
    expect(container.querySelector(".quest-create-card")).toBeNull()
    expect(container.querySelector(".today-loading")).toBeVisible()
  })

  it.each(["/sign-in", "/sign-up"])(
    "does not show the signed-in shell on the %s account page",
    (pathname) => {
      navigationState.pathname = pathname

      render(<RouteLoadingScreen />)

      expect(
        screen.getByRole("status", { name: "Opening your account" }),
      ).toBeVisible()
      expect(
        screen.queryByRole("navigation", { name: "Primary navigation" }),
      ).not.toBeInTheDocument()
    },
  )
})
