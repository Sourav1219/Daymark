import { randomUUID } from "node:crypto"

import { expect, test, type Page } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

async function register(page: Page, label: string) {
  await page.goto("/sign-up")
  await page.getByLabel("Name").fill(`${label} Operator`)
  await page.getByLabel("Email").fill(`${label}-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)
}

test("creates and clears a Quest with keyboard-only Quest controls", async ({
  page,
}) => {
  const title = `Keyboard Quest ${randomUUID().slice(0, 8)}`
  await register(page, "keyboard")

  await page.getByRole("button", { name: "New task", exact: true }).focus()
  await page.keyboard.press("Enter")
  const composer = page.getByRole("dialog", { name: "New task" })
  const titleField = composer.getByLabel("Task title")
  await expect(titleField).toBeFocused()
  await titleField.pressSequentially(title)

  await page.keyboard.press("Control+Enter")
  await expect(composer).toHaveCount(0)
  const quest = page.getByRole("article", { name: title, exact: true })
  await expect(quest).toBeVisible()
  const check = quest.getByRole("button", { name: `Clear ${title}` })
  await check.focus()
  await expect(check).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(
    page.getByRole("dialog").filter({ hasText: title }),
  ).toBeVisible()
  await page.goto("/today")
  await expect(quest).toHaveAttribute("data-status", "completed")
})
