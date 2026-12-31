import { randomUUID } from "node:crypto"

import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test.use({ locale: "en-IN", timezoneId: "Asia/Kolkata" })

test("creates, edits, clears, reopens, deletes, and restores a Quest", async ({
  page,
}) => {
  test.setTimeout(180_000)
  const originalTitle = "Map the silent corridor"
  const editedTitle = "Map the spectral corridor"

  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Quest Operator")
  await page.getByLabel("Email").fill(`quest-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)

  await page.getByRole("button", { name: "View 0 day streak" }).click()
  const manualStreak = page.getByRole("dialog", { name: "Start your streak" })
  await expect(manualStreak).toBeVisible()
  await expect(manualStreak.getByText("Personal best")).toBeVisible()
  await expect(manualStreak.getByRole("timer")).toHaveCount(0)
  expect(
    await manualStreak
      .locator("..")
      .evaluate((stage) => stage.parentElement?.id),
  ).toBe("app-device-viewport")
  await manualStreak.getByRole("button", { name: "Back to tasks" }).click()
  await expect(manualStreak).toBeHidden()

  await page.goto("/quests")
  const createForm = page.locator("form", {
    has: page.getByRole("button", { name: "Create Task" }),
  })

  await createForm.getByLabel("Task title").fill(originalTitle)
  await createForm
    .getByLabel("Description")
    .fill("Record the safe route before the signal fades.")
  await createForm
    .getByRole("combobox", { name: "Priority" })
    .selectOption("high")
  await createForm
    .getByRole("group", { name: "Day" })
    .getByRole("button", { name: "Tomorrow", exact: true })
    .click()
  // When: From → To, typed as people type times.
  const startTime = createForm.getByLabel("Start time · IST")
  await startTime.fill("9:03am")
  await startTime.press("Tab")
  await expect(startTime).toHaveValue("9:03")
  const dueTime = createForm.getByLabel("Due time · IST")
  await dueTime.fill("6:07pm")
  await dueTime.press("Tab")
  await expect(dueTime).toHaveValue("6:07")
  await createForm.getByRole("button", { name: "Create Task" }).click()
  await expect(
    page.getByRole("dialog", { name: "Task created!" }),
  ).toBeVisible()
  await page.getByRole("link", { name: "Continue" }).click()

  await page.goto("/quests?view=all")
  await expect(page.getByLabel("Parent task")).toHaveCount(0)
  await page.getByRole("searchbox", { name: "Search" }).fill(originalTitle)

  let quest = page.getByRole("article", { name: originalTitle })
  await expect(quest).toBeVisible()
  await expect(quest.getByText("high priority")).toBeVisible()
  await quest.getByText("Edit Task", { exact: true }).click()
  const editPanel = quest.locator("form").filter({ hasText: "Save changes" })
  await expect(editPanel.getByLabel("Parent task")).toHaveCount(0)
  await editPanel.getByLabel("Task title").fill(editedTitle)
  await editPanel.getByLabel("Priority").selectOption("critical")
  await editPanel.getByRole("button", { name: "Save changes" }).click()
  await expect(quest).toBeHidden()

  await page.getByRole("searchbox", { name: "Search" }).fill(editedTitle)
  await expect(page).toHaveURL(/search=Map(?:\+|%20)the(?:\+|%20)spectral/u)
  quest = page.getByRole("article", { name: editedTitle })
  await expect(quest).toBeVisible()
  await expect(quest.getByText("critical priority")).toBeVisible()

  await quest.getByRole("button", { name: `Complete ${editedTitle}` }).click()
  const earnedStreak = page.getByRole("dialog", { name: "1-day streak" })
  await expect(earnedStreak).toBeVisible()
  await expect(earnedStreak.getByText("Streak started")).toBeVisible()
  await expect(earnedStreak.getByText("+50 XP")).toBeVisible()
  await earnedStreak.getByRole("button", { name: "Done" }).click()
  await expect(quest).toBeHidden()

  await page.goto("/today")
  await expect(
    page.getByRole("heading", { name: "Done", exact: true }),
  ).toBeVisible()
  await expect(page.getByRole("article", { name: editedTitle })).toBeVisible()
  await expect(
    page.getByRole("status").getByText("All caught up", { exact: true }),
  ).toBeVisible()
  await expect(page.getByLabel("Points for selected date")).not.toBeVisible()
  await page.getByRole("link", { name: "Previous day" }).first().click()
  await expect(page).toHaveURL(/\/today\?date=\d{4}-\d{2}-\d{2}$/u)
  const previousDate = new URL(page.url()).searchParams.get("date")
  expect(previousDate).not.toBeNull()
  await expect(page.getByText("A quiet day", { exact: true })).toBeVisible()
  await expect(page.getByRole("article", { name: editedTitle })).toHaveCount(0)
  await page.getByRole("link", { name: "Profile" }).first().click()
  await expect(page).toHaveURL("/profile")
  await page.goto("/trash")
  await expect(
    page.getByRole("heading", { level: 1, name: "Trash" }),
  ).toBeVisible()
  await page.getByRole("link", { name: "Progress" }).first().click()
  await expect(page).toHaveURL("/progress")
  const history = page.getByRole("region", { name: "Recent wins" })
  await expect(
    page.getByRole("progressbar", { name: "Today: 50 of 50 points" }),
  ).toBeVisible()
  await expect(
    page.getByRole("region", { name: "This week" }).getByText("50 / 50 points"),
  ).toBeVisible()
  await expect(history.getByText(editedTitle)).toBeVisible()
  await expect(
    history.locator(".pg-wins__list strong").getByText("+50", {
      exact: true,
    }),
  ).toBeVisible()
  await history.getByRole("link", { name: editedTitle }).click()
  await expect(page).toHaveURL(
    /\/today\?date=\d{4}-\d{2}-\d{2}&task=[0-9a-f-]{36}$/u,
  )
  const focusedHistoryTask = page.getByRole("article", { name: editedTitle })
  await expect(focusedHistoryTask).toBeVisible()
  await expect(focusedHistoryTask).toBeFocused()
  await expect(
    page.getByRole("heading", { name: "Done", exact: true }),
  ).toBeVisible()

  await page.goto("/cleared")
  quest = page.getByRole("article", { name: editedTitle })
  await expect(quest).toBeVisible()
  await expect(
    quest.locator('[data-slot="badge"]').filter({ hasText: /^Cleared$/u }),
  ).toBeVisible()
  await quest.getByRole("button", { name: "Reopen Task" }).click()
  await expect(quest).toBeHidden()

  await page.goto("/quests?view=all")
  await page.getByRole("searchbox", { name: "Search" }).fill(editedTitle)
  quest = page.getByRole("article", { name: editedTitle })
  await expect(quest).toBeVisible()
  await quest.getByRole("button", { name: "Delete Task" }).click()
  const dialog = page.getByRole("alertdialog")
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Move to Trash" }).click()
  await expect(dialog).toBeHidden()
  await expect(quest).toBeHidden()

  await page.goto("/trash")
  const trashed = page.getByRole("article", { name: editedTitle })
  await expect(trashed).toBeVisible()
  await trashed.getByRole("button", { name: "Restore Task" }).click()
  const restoreTimeline = page.getByRole("alertdialog", {
    name: "Restore for today",
  })
  await expect(restoreTimeline).toBeVisible()
  // Restoring is today-only: no day switch, just From and To boxes.
  await expect(restoreTimeline.getByRole("group", { name: "Day" })).toHaveCount(
    0,
  )
  await expect(restoreTimeline.getByLabel("Start time · IST")).toBeVisible()
  await expect(restoreTimeline.getByLabel("Due time · IST")).toBeVisible()
  await restoreTimeline.getByRole("button", { name: "Restore to Home" }).click()
  await expect(page).toHaveURL(/\/today$/u)
  await expect(page.getByRole("article", { name: editedTitle })).toBeVisible()

  await page.goto("/quests?view=all")
  await page.getByRole("searchbox", { name: "Search" }).fill(editedTitle)
  await expect(page.getByRole("article", { name: editedTitle })).toBeVisible()

  const accessibility = await new AxeBuilder({ page }).analyze()
  expect(accessibility.violations).toEqual([])
})
