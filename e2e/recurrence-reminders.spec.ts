import { randomUUID } from "node:crypto"

import { expect, test, type Page } from "@playwright/test"
import { DateTime } from "luxon"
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

function futureLocalInput(days: number, hour: number) {
  return DateTime.now()
    .setZone(timezoneId)
    .plus({ days })
    .set({ hour, minute: 0 })
    .toFormat("yyyy-MM-dd'T'HH:mm")
}

test("previews recurrence, creates the next Quest, and manages a reminder", async ({
  page,
}) => {
  const title = `Recurring Quest ${randomUUID().slice(0, 8)}`
  await register(page)
  await page.goto("/quests")

  const createForm = page.locator("form", {
    has: page.getByRole("button", { name: "Create Task" }),
  })
  await createForm.getByLabel("Task title").fill(title)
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
  await page.getByRole("link", { name: "Continue" }).click()
  await page.goto("/quests?view=all")
  await page.getByRole("searchbox", { name: "Search" }).fill(title)

  let quest = page.getByRole("article", { name: title })
  await expect(quest.getByText("Recurring", { exact: true })).toBeVisible()
  await quest.getByRole("button", { name: `Complete ${title}` }).click()
  const completion = page.getByRole("dialog").filter({ hasText: title })
  await expect(completion).toBeVisible()
  await completion.getByRole("button", { name: /Done|Continue/u }).click()
  quest = page.getByRole("article", { name: title })
  await expect(quest).toBeVisible()
  await expect(quest.getByText("Recurring", { exact: true })).toBeVisible()

  await page.goto("/settings")
  await page
    .getByRole("combobox", { name: "Task", exact: true })
    .selectOption({ label: title })
  const deadlineMessage =
    "Choose a reminder time at or before the task deadline."
  await page.getByLabel("Remind at · IST").fill(futureLocalInput(4, 8))
  await page.getByLabel("Channel").selectOption("in_app")
  await page.getByRole("button", { name: "Create reminder" }).click()
  await expect(page.getByText(deadlineMessage)).toBeVisible()
  await page
    .getByRole("combobox", { name: "Task", exact: true })
    .selectOption({ label: title })
  await page.getByLabel("Remind at · IST").fill(futureLocalInput(1, 8))
  await page.getByLabel("Channel").selectOption("in_app")
  await page.getByRole("button", { name: "Create reminder" }).click()
  await expect(
    page.getByText("Reminder scheduled", { exact: true }),
  ).toBeVisible()
  const schedule = page.getByRole("listitem").filter({ hasText: title })
  await expect(schedule.getByText("pending", { exact: true })).toBeVisible()
  await expect(schedule.getByRole("link", { name: title })).toHaveAttribute(
    "href",
    /\/today\?task=[0-9a-f-]{36}$/u,
  )
  await schedule.getByText("Edit reminder", { exact: true }).click()
  await schedule.getByLabel("Remind at · IST").fill(futureLocalInput(4, 8))
  await schedule.getByRole("button", { name: "Save reminder" }).click()
  await expect(schedule.getByText(deadlineMessage)).toBeVisible()
  await schedule.getByRole("button", { name: "Cancel reminder" }).click()
  await expect(
    page.getByText("Reminder cancelled", { exact: true }),
  ).toBeVisible()
  await expect(schedule.getByText("cancelled", { exact: true })).toBeVisible()
})
