import { randomUUID } from "node:crypto"
import { test, expect } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test.describe("Phase 3 - Complete Route, Page & Navigation Audit", () => {
  test.setTimeout(120_000)

  test("1. Public Legal Pages: Direct Open, Refresh, History, and UI Navigation", async ({
    page,
  }) => {
    const consoleErrors: string[] = []
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text())
    })

    const publicRoutes = [
      { path: "/about", headingText: "About Traketo" },
      { path: "/contact", headingText: "Contact" },
      { path: "/terms", headingText: "Terms" },
      { path: "/privacy", headingText: "Privacy" },
      { path: "/privacy/policy", headingText: "Policy" },
      { path: "/privacy/inventory", headingText: "Inventory" },
      { path: "/privacy/consent", headingText: "Consent" },
      { path: "/privacy/rights", headingText: "Privacy requests" },
      { path: "/~offline", headingText: "Offline" },
    ]

    for (const route of publicRoutes) {
      // Direct opening
      const res = await page.goto(route.path, { waitUntil: "domcontentloaded" })
      expect(res?.status()).toBeLessThan(400)

      // Verify page is not a blank screen
      const heading = page.getByRole("heading", {
        level: 1,
        name: new RegExp(route.headingText, "i"),
      })
      await expect(heading).toBeVisible()

      // Refresh
      await page.reload({ waitUntil: "domcontentloaded" })
      await expect(heading).toBeVisible()
    }

    await page.goto("/privacy/policy")
    await page.getByRole("link", { name: "Data Inventory" }).click()
    await expect(page).toHaveURL(/\/privacy\/inventory$/u)
    await page.reload()
    await expect(
      page.getByRole("link", { name: "Data Inventory" }),
    ).toHaveAttribute("aria-current", "page")

    // Test browser back and forward history
    await page.goto("/about", { waitUntil: "domcontentloaded" })
    await page.goto("/contact", { waitUntil: "domcontentloaded" })

    await page.goBack({ waitUntil: "domcontentloaded" })
    await page.waitForURL("**/about*")
    expect(page.url()).toContain("/about")

    await page.goForward({ waitUntil: "domcontentloaded" })
    await page.waitForURL("**/contact*")
    expect(page.url()).toContain("/contact")

    // Filter out expected third-party or network telemetry noise if any
    const realErrors = consoleErrors.filter(
      (e) => !e.includes("favicon") && !e.includes("sentry"),
    )
    expect(realErrors).toHaveLength(0)
  })

  test("2. Auth Pages: Direct Open, Dynamic Query Params, Session Expired Messaging", async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" })
    // /sign-in first visit: the intro, with sign-in one tap away
    await page.goto("/sign-in", { waitUntil: "domcontentloaded" })
    expect((await page.title()).toLowerCase()).toContain("sign in")
    await expect(page.getByRole("button", { name: "Skip" })).toBeVisible()
    await expect(
      page.getByRole("button", { name: "I already have an account" }),
    ).toBeVisible()
    // Skipping the intro opens the sign-up sheet. Retry until the page has
    // hydrated: a tap before React attaches its handlers does nothing.
    await expect(async () => {
      await page.getByRole("button", { name: "Skip" }).click({ timeout: 2_000 })
      await expect(
        page.getByRole("heading", { name: "Create your account" }),
      ).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 20_000 })

    // /sign-in login mode
    await page.goto("/sign-in?mode=login", { waitUntil: "domcontentloaded" })
    const emailInput = page.getByLabel("Email")
    await expect(emailInput).toBeVisible()

    // /sign-up
    await page.goto("/sign-up", { waitUntil: "domcontentloaded" })
    await expect(page.getByLabel("Name", { exact: true })).toBeVisible()

    // /forgot-password
    await page.goto("/forgot-password", { waitUntil: "domcontentloaded" })
    expect((await page.innerText("body")).toLowerCase()).toContain("password")

    // /verify-email
    await page.goto("/verify-email", { waitUntil: "domcontentloaded" })
    expect((await page.innerText("body")).toLowerCase()).toContain(
      "verification",
    )

    // /sign-out without params
    await page.goto("/sign-out", { waitUntil: "domcontentloaded" })
    expect(await page.innerText("body")).toContain("signed out")

    // /sign-out?reason=expired
    await page.goto("/sign-out?reason=expired", {
      waitUntil: "domcontentloaded",
    })
    expect((await page.innerText("body")).toLowerCase()).toContain(
      "session expired",
    )

    // /sign-out?reason=deleted
    await page.goto("/sign-out?reason=deleted", {
      waitUntil: "domcontentloaded",
    })
    expect((await page.innerText("body")).toLowerCase()).toContain(
      "account deleted",
    )

    // /session-expired redirect
    await page.goto("/session-expired", { waitUntil: "domcontentloaded" })
    expect(page.url()).toContain("/sign-out")
    expect(page.url()).toContain("reason=expired")
    expect((await page.innerText("body")).toLowerCase()).toContain(
      "session expired",
    )

    // /unauthorized redirect
    await page.goto("/unauthorized", { waitUntil: "domcontentloaded" })
    expect(page.url()).toContain("/sign-out")
    expect(page.url()).toContain("reason=expired")
  })

  test("3. 404 Page Behavior, Deep Links & Recovery CTAs", async ({ page }) => {
    const res = await page.goto("/totally-nonexistent-path-abc-123", {
      waitUntil: "domcontentloaded",
    })
    expect(res?.status()).toBe(404)
    expect(await page.innerText("body")).toContain("We can’t find that page")

    // Test recovery CTA
    const homeLink = page.locator("a[href='/sign-in']").first()
    await homeLink.click()
    await page.waitForURL("**/sign-in*")
    expect(page.url()).toContain("/sign-in")

    const retired = await page.goto("/privacy/nominee")
    expect(retired?.status()).toBe(404)
  })

  test("4. Protected Route Guards: Bypassed Direct Navigation Prevention", async ({
    page,
  }) => {
    const protectedPaths = [
      "/today",
      "/quests",
      "/cleared",
      "/gates",
      "/timer",
      "/progress",
      "/profile",
      "/settings",
      "/settings/privacy-data",
      "/app",
      "/app/workspaces/00000000-0000-0000-0000-000000000001",
    ]

    for (const path of protectedPaths) {
      await page.goto(path, { waitUntil: "domcontentloaded" })
      expect(page.url()).toContain("/sign-in")
      expect(page.url()).toContain("next=")
      expect(page.url()).toContain(encodeURIComponent(path).slice(0, 10))
    }
  })

  test("5. Authenticated App Navigation, Shell Layout, and History Traversal", async ({
    page,
  }) => {
    const email = `audit-${randomUUID()}@example.com`
    const password = "audit-password-123!"

    // Start at /app to trigger redirect to /sign-in
    await page.goto("/app")
    await expect(page).toHaveURL(/\/sign-in\?next=%2Fapp$/u)

    // Switch to sign-up mode and register
    await page.getByRole("button", { name: "Sign up with email" }).click()
    await page.getByLabel("Name").fill("Audit Lead")
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Password", { exact: true }).fill(password)
    await page.locator("#termsAccepted").check()
    await page.locator("#privacyNoticeAcknowledged").check()
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click()
    await completeEmailVerification(page)

    // Expect entrance into Today
    await expect(page).toHaveURL(/\/today$/u)

    // Test navigation between protected views
    const protectedViews = [
      { name: "Quests", path: "/quests" },
      { name: "Cleared", path: "/cleared" },
      { name: "Gates", path: "/gates" },
      { name: "Timer", path: "/timer" },
      { name: "Progress", path: "/progress" },
      { name: "Profile", path: "/profile" },
      { name: "Settings", path: "/settings" },
    ]

    for (const view of protectedViews) {
      await page.goto(view.path, { waitUntil: "domcontentloaded" })
      expect(page.url()).toContain(view.path)

      // Content check
      const bodyText = await page.innerText("body")
      expect(bodyText).not.toContain(
        "Application error: a client-side exception has occurred",
      )
      expect(bodyText.trim().length).toBeGreaterThan(100)

      // Reload check
      await page.reload({ waitUntil: "domcontentloaded" })
      expect(page.url()).toContain(view.path)
    }

    // Verify Settings page contains Reminder preferences
    await page.goto("/settings", { waitUntil: "domcontentloaded" })
    const settingsBody = await page.innerText("body")
    expect(settingsBody).toContain("Reminder")

    await page.goto("/profile")
    await expect(page.getByRole("region", { name: "Tasks" })).toHaveCount(0)

    await page.waitForLoadState("networkidle")
    await page.getByRole("button", { name: /^Time zone/u }).click()
    await expect(page.getByRole("dialog", { name: "Time zone" })).toBeVisible()
    await expect(
      page.getByRole("button", { name: "Save time zone" }),
    ).toBeVisible()

    // Test forbidden workspace boundary
    await page.goto(`/app/workspaces/${randomUUID()}`)
    await expect(
      page.getByRole("heading", {
        name: "This workspace is outside your access boundary.",
      }),
    ).toBeVisible()
    await page.getByRole("link", { name: "Return to your tasks" }).click()
    await expect(page).toHaveURL(/\/today$/u)

    // Test Browser Back and Forward in authenticated state
    const navigation = page.getByRole("navigation", {
      name: "Primary navigation",
    })
    const timerLink = navigation.getByRole("link", { name: /^Timer/u })
    await timerLink.click()
    await page.waitForURL("**/timer*")
    expect(page.url()).toContain("/timer")

    const todayLink = navigation.getByRole("link", { name: /^Home/u })
    await todayLink.click()
    await page.waitForURL("**/today*")
    expect(page.url()).toContain("/today")

    await page.goBack()
    await page.waitForURL("**/timer*")
    expect(page.url()).toContain("/timer")

    await page.goForward()
    await page.waitForURL("**/today*")
    expect(page.url()).toContain("/today")

    // Logout
    await page.getByRole("link", { name: "Profile" }).click()
    await page.getByRole("button", { name: "Sign out" }).click()
    await expect(page).toHaveURL(/\/sign-out\?next=%2Ftoday$/u)
  })
})
