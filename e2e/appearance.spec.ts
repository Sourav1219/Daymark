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
  await page.goto("/profile")
  const open = page.getByRole("button", { name: /^Appearance/ })
  const dialog = page.getByRole("dialog", { name: "Appearance" })
  const stored = () =>
    page.evaluate(() => localStorage.getItem("traketo:appearance"))
  await open.click()
  await expect(dialog.locator(".appearance-preview")).toHaveCount(3)
  await dialog.getByRole("button", { name: "Light" }).click()
  await expect(root).not.toHaveClass(/\bdark\b/)
  await expect(root).not.toHaveAttribute("data-appearance-transition", "")
  expect(await stored()).toBeNull()
  await dialog.getByRole("button", { name: "Close" }).click()
  await page.getByRole("button", { name: /Cookie preferences/ }).click()
  await page
    .getByRole("checkbox", { name: "Toggle optional preferences" })
    .check()
  await page.getByRole("button", { name: "Save choices" }).click()
  await expect.poll(stored).toBe("light")
  await page.reload()
  await expect(open).toContainText("Light")
  await expect(root).not.toHaveClass(/\bdark\b/)
  await page.emulateMedia({
    colorScheme: "light",
    reducedMotion: "no-preference",
  })
  await open.click()
  await page.evaluate(() => {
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
    await dialog.getByRole("button", { name, exact: true }).click()
    await expect(page.locator("body")).toHaveAttribute(
      "data-wipe",
      `${name.toLowerCase()} ::view-transition-new(root) 0.6`,
    )
    await expect(root).not.toHaveAttribute("data-appearance-transition", "")
  }
  await expect(root).toHaveClass(/\bdark\b/)
  await expect.poll(stored).toBe("dark")
  await dialog.getByRole("button", { name: "Close" }).click()
  await page.getByRole("button", { name: /Cookie preferences/ }).click()
  await page.getByRole("button", { name: /withdraw consent/ }).click()
  await expect.poll(stored).toBeNull()
  await expect(open).toContainText("System")
  await expect(root).not.toHaveClass(/\bdark\b/)
  await page.emulateMedia({ colorScheme: "dark" })
  await expect(root).toHaveClass(/\bdark\b/)
  await context.setOffline(true)
  await open.click()
  await dialog.getByRole("button", { name: "Light" }).click()
  await expect(root).not.toHaveClass(/\bdark\b/)
})
