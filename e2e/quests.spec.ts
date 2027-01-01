import { startTask, addTask, deleteTask } from "./helpers/home-tasks"
import { randomUUID } from "node:crypto"

import AxeBuilder from "@axe-core/playwright"
import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test.use({ locale: "en-IN", timezoneId: "Asia/Kolkata" })

test("creates, edits and completes a task, then deletes and restores another", async ({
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

  const createForm = await startTask(page, originalTitle)
  await createForm
    .getByRole("button", { name: "Tomorrow", exact: true })
    .click()
  await createForm
    .getByLabel("Description")
    .fill("Record the safe route before the signal fades.")
  await createForm
    .getByRole("combobox", { name: "Priority" })
    .selectOption("high")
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
  await expect(createForm).toBeHidden()
  await expect(page.locator("[data-delivery]")).toHaveCount(0)
  const original = page.getByRole("article", {
    name: originalTitle,
    exact: true,
  })
  await expect(original).toBeVisible()
  await original
    .getByRole("button", { name: `Edit task ${originalTitle}` })
    .click()
  const edit = page.getByRole("dialog", { name: "Edit task" })
  await edit.getByLabel("Task title").fill(editedTitle)
  await edit.getByRole("button", { name: "Anytime", exact: true }).click()
  await edit
    .getByRole("combobox", { name: "Priority" })
    .selectOption("critical")
  await edit.getByRole("button", { name: "Save changes" }).click()
  await expect(edit).toHaveCount(0)
  await page.goto("/today")
  const quest = page.getByRole("article", { name: editedTitle, exact: true })
  await quest.getByRole("button", { name: `Clear ${editedTitle}` }).click()
  const earnedStreak = page.getByRole("dialog", { name: "1-day streak" })
  await expect(earnedStreak).toBeVisible()
  await expect(earnedStreak.getByText("Streak started")).toBeVisible()
  await expect(earnedStreak.getByText("+50 XP")).toBeVisible()
  await earnedStreak.getByRole("button", { name: "Done" }).click()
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

  await expect(focusedHistoryTask).toHaveAttribute("data-status", "completed")
  await page.goto("/today")
  const recoveryTitle = "Recover a separate task"
  await addTask(page, recoveryTitle)
  await deleteTask(page, recoveryTitle)
  await page.getByRole("link", { name: /Deleted today/ }).click()
  const trashed = page.getByRole("article", { name: recoveryTitle })
  await expect(trashed).toBeVisible()
  await trashed.getByRole("button", { name: "Restore Task" }).click()
  const restoreTimeline = page.getByRole("alertdialog", {
    name: "Restore for today",
  })
  await expect(restoreTimeline).toBeVisible()
  // Restore is today-only. Near midnight the default is Anytime today.
  await expect(restoreTimeline.getByRole("group", { name: "Day" })).toHaveCount(
    0,
  )
  const anytime = restoreTimeline.getByRole("button", { name: "Anytime today" })
  const timed = restoreTimeline.getByRole("button", { name: "Pick a time" })
  const flexible = (await anytime.getAttribute("aria-pressed")) === "true"
  if (await timed.isEnabled()) {
    if (flexible) await timed.click()
    await expect(restoreTimeline.getByLabel("Start time · IST")).toBeVisible()
    await expect(restoreTimeline.getByLabel("Due time · IST")).toBeVisible()
    if (flexible) await anytime.click()
  } else {
    await expect(anytime).toHaveAttribute("aria-pressed", "true")
  }
  await restoreTimeline.getByRole("button", { name: "Restore to Home" }).click()
  await expect(page).toHaveURL(/\/today$/u)
  await expect(page.getByRole("article", { name: recoveryTitle })).toBeVisible()

  await page.reload()
  await expect(page.getByRole("article", { name: recoveryTitle })).toBeVisible()

  const accessibility = await new AxeBuilder({ page }).analyze()
  expect(accessibility.violations).toEqual([])
})
