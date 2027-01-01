import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test("retired pages lead to current destinations without legacy controls", async ({
  page,
}) => {
  test.setTimeout(120000)
  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Phase Five Operator")
  await page.getByLabel("Email").fill(`phase-five-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)

  for (const [old, destination] of [
    ["/quests", "/today"],
    ["/quests?view=all&arrange=1", "/today"],
    ["/quests?gateId=" + randomUUID(), "/today"],
    ["/gates", "/today"],
    ["/cleared?page=2", "/today"],
    ["/quests?view=trash", "/trash"],
    ["/settings", "/profile"],
    ["/settings/privacy-data", "/privacy"],
  ] as const) {
    await page.goto(old)
    await expect(page).toHaveURL(destination)
    await expect(
      page.locator(
        ".task-browser,.list-create,.preferences-page,.quest-search-tools",
      ),
    ).toHaveCount(0)
  }
  await page.goto("/profile")
  await page.getByRole("button", { name: /^Notifications/ }).click()
  await expect(
    page.getByRole("dialog", { name: "Notifications" }),
  ).toBeVisible()
  await expect(page.getByText("Manage task reminders")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Control+k")
  const menu = page.getByRole("dialog", { name: "Command menu" })
  await expect(menu).toBeVisible()
  await expect(
    menu.getByText(/All Tasks|Go to Lists|Go to Completed|Go to Settings/i),
  ).toHaveCount(0)
})
