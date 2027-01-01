import { startTask } from "./helpers/home-tasks"
import { randomUUID } from "node:crypto"

import { expect, test, type Page } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

const timezoneId = "Asia/Kolkata"
test.use({ locale: "en-IN", timezoneId })

async function register(page: Page) {
  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Recurrence Operator")
  await page.getByLabel("Email").fill(`recurrence-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)
}

test("previews a daily repeat and shows its next occurrence on Home", async ({
  page,
}) => {
  const title = `Recurring Quest ${randomUUID().slice(0, 8)}`
  await register(page)
  const createForm = await startTask(page, title)
  await createForm
    .getByRole("group", { name: "Day" })
    .getByRole("button", { name: "Tomorrow", exact: true })
    .click()
  await createForm.getByText("More options", { exact: true }).click()
  await createForm.getByLabel("Repeat").selectOption("RRULE:FREQ=DAILY")
  await expect(
    createForm.getByText(
      "The next task will be scheduled after this one is completed.",
    ),
  ).toBeVisible()
  await createForm.getByRole("button", { name: "Create Task" }).click()
  await expect(createForm).toHaveCount(0)
  await expect(page.locator("[data-delivery]")).toHaveCount(0)
  const task = page.getByRole("article", { name: title, exact: true })
  await expect(task).toBeVisible()
  const nextDay = await page
    .getByRole("link", { name: "Next day" })
    .getAttribute("href")
  if (!nextDay) throw new Error("Missing next day")
  await task.getByRole("button", { name: `Clear ${title}` }).click()
  const completion = page.getByRole("dialog").filter({ hasText: title })
  await completion.getByRole("button", { name: /Done|Continue/u }).click()
  await page.goto(nextDay)
  await expect(task).toBeVisible()
  await expect(
    task.getByRole("button", { name: `Clear ${title}` }),
  ).toBeEnabled()
})
