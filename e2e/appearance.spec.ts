import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test("appearance follows the device, honors an explicit choice and clears it on withdrawal", async ({
  page,
  context,
}) => {
  test.setTimeout(120000)
  await page.emulateMedia({ colorScheme: "dark", reducedMotion: "reduce" })
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto("/sign-up", { waitUntil: "networkidle" })
  const root = page.locator("html")
  await expect(root).toHaveClass(/\bdark\b/)
  await page.getByLabel("Name").fill("Appearance test")
  await page.getByLabel("Email").fill(`theme-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create account" }).click()
  await completeEmailVerification(page)
  await page.getByRole("button", { name: "New task", exact: true }).click()
  await page.getByLabel("Task title").fill("Schedule test")
  await page.locator(".today-sheet .quest-date-trigger").click()
  await page
    .locator(".quest-date-popover button[data-day]:not([disabled])")
    .first()
    .click()
  await expect(page.locator(".quest-date-popover")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(page.locator(".today-sheet")).toHaveCount(0)
  const browserColor = page.locator('meta[name="theme-color"]')
  await expect(browserColor).toHaveAttribute("content", "#101010")
  await page.getByRole("link", { name: "Profile", exact: true }).click()
  await expect(page).toHaveURL(/\/profile$/)
  await expect(browserColor).toHaveAttribute("content", "#101010")
  const toggle = page.getByRole("button", {
    name: /^Switch to (dark|light) theme$/,
  })
  const stored = () =>
    page.evaluate(() => localStorage.getItem("traketo:appearance"))
  await expect(toggle).toHaveAccessibleName("Switch to light theme")
  await toggle.click()
  await expect(browserColor).toHaveAttribute("content", "#eaf1fe")
  await expect(root).not.toHaveClass(/\bdark\b/)
  await expect(root).not.toHaveAttribute("data-appearance-transition", "")
  expect(await stored()).toBeNull()
  await page.getByRole("button", { name: /Cookie preferences/ }).click()
  await page
    .getByRole("checkbox", { name: "Toggle optional preferences" })
    .check()
  await page.getByRole("button", { name: "Save choices" }).click()
  await expect.poll(stored).toBe("light")
  await page.reload()
  await expect(toggle).toHaveAccessibleName("Switch to dark theme")
  await expect(root).not.toHaveClass(/\bdark\b/)
  await page.emulateMedia({
    colorScheme: "light",
    reducedMotion: "no-preference",
  })
  await page.evaluate(() => {
    document.addEventListener("animationstart", (event) => {
      if (event.animationName !== "appearance-wipe") return
      const root = document.documentElement
      const bar = document.querySelector(".app-tabbar .tab-item")!
      document.body.dataset.wipeTiming = getComputedStyle(
        root,
        event.pseudoElement,
      ).animationTimingFunction
      document.body.dataset.navTransition =
        getComputedStyle(bar).transitionDuration
    })
    document.addEventListener("animationend", (event) => {
      if (event.animationName === "appearance-wipe") {
        document.body.dataset.wipe = [
          document.documentElement.dataset.appearance,
          event.pseudoElement,
          event.elapsedTime,
        ].join(" ")
      }
    })
  })
  for (const name of ["Dark", "Light", "Dark"]) {
    await expect(toggle).toHaveAccessibleName(
      `Switch to ${name.toLowerCase()} theme`,
    )
    await toggle.click()
    await expect(page.locator("body")).toHaveAttribute(
      "data-wipe",
      `${name.toLowerCase()} ::view-transition-new(root) 0.6`,
    )
    await expect(root).not.toHaveAttribute("data-appearance-transition", "")
    await expect(page.locator("body")).toHaveAttribute(
      "data-wipe-timing",
      "cubic-bezier(0.65, 0, 0.35, 1)",
    )
    await expect(page.locator("body")).toHaveAttribute(
      "data-nav-transition",
      "0s",
    )
  }
  await expect(root).toHaveClass(/\bdark\b/)
  await expect.poll(stored).toBe("dark")
  await page.getByRole("button", { name: /Cookie preferences/ }).click()
  await page.getByRole("button", { name: /withdraw consent/ }).click()
  await expect.poll(stored).toBeNull()
  await expect(root).toHaveAttribute("data-appearance", "system")
  await expect(root).not.toHaveClass(/\bdark\b/)
  await page.emulateMedia({ colorScheme: "dark" })
  await expect(root).toHaveClass(/\bdark\b/)
  await context.setOffline(true)
  await toggle.click()
  await expect(root).not.toHaveClass(/\bdark\b/)
})
