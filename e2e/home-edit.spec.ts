import { openOfflineStorage } from "./helpers/home-tasks"
import { randomUUID } from "node:crypto"
import { expect, test, type Locator } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

async function sheetLayout(dialog: Locator) {
  return dialog.evaluate((sheet) => {
    const bounds = sheet.getBoundingClientRect()
    const title = sheet.querySelector('input[name="title"]')!
    const frame = sheet.closest("#app-device-viewport")!
    return {
      titleTop: Math.round(title.getBoundingClientRect().top - bounds.top),
      bottomGap: Math.round(
        frame.getBoundingClientRect().bottom - bounds.bottom,
      ),
    }
  })
}

test("edit an Anytime task from Home, schedule it and move it back", async ({
  page,
  context,
}) => {
  test.setTimeout(150000)
  page.setDefaultTimeout(20000)
  await page.setViewportSize({ width: 375, height: 650 })
  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Home Editor")
  await page.getByLabel("Email").fill(`editor-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create account" }).click()
  await completeEmailVerification(page)
  await page.emulateMedia({
    colorScheme: "dark",
    reducedMotion: "no-preference",
  })
  await expect(page.locator("html")).toHaveClass(/\bdark\b/)
  await page.getByRole("button", { name: "New task", exact: true }).click()
  const dialog = page.getByRole("dialog")
  await dialog.getByLabel("Task title").fill("Playing")
  await dialog.getByRole("button", { name: "Tomorrow", exact: true }).click()
  await expect(dialog).toHaveAttribute("data-step", "3")
  await dialog.evaluate(async (sheet) => {
    await Promise.all(
      sheet
        .getAnimations()
        .map((animation) => animation.finished.catch(() => {})),
    )
  })
  const newLayout = await sheetLayout(dialog)
  expect(newLayout.bottomGap).toBeGreaterThan(0)
  await page.emulateMedia({ colorScheme: "light" })
  await expect(page.locator("html")).not.toHaveClass(/\bdark\b/)
  expect(await sheetLayout(dialog)).toEqual(newLayout)
  await dialog.getByRole("button", { name: "Anytime", exact: true }).click()
  await dialog.getByRole("button", { name: "Create Task" }).click()
  const task = page.getByRole("article", { name: "Playing", exact: true })
  await expect(task).toBeVisible()
  await expect
    .poll(async () => (await task.boundingBox())?.height)
    .toBeLessThan(86)
  await task.getByText("Playing", { exact: true }).click()
  await dialog.getByRole("button", { name: "Tomorrow", exact: true }).click()
  await dialog.getByRole("button", { name: "Save changes" }).click()
  await expect(dialog).toHaveCount(0)
  const updateNotice = page.locator("[data-delivery]")
  await expect(
    updateNotice.getByText("Task updated", { exact: true }),
  ).toBeVisible()
  await expect(updateNotice.locator("[data-task-fox]")).toBeVisible()
  await expect(page).toHaveURL(/\/today$/u)
  await expect(task).toHaveCount(0)
  await page.getByRole("link", { name: "Next day" }).click()
  await task.getByRole("button", { name: "Edit task Playing" }).click()
  await expect(dialog.getByLabel("Task title")).toHaveValue("Playing")
  await expect(
    dialog.getByRole("button", { name: "Tomorrow", exact: true }),
  ).toHaveAttribute("aria-pressed", "true")
  await dialog.getByRole("button", { name: "Tomorrow", exact: true }).click()
  await expect(dialog).toHaveAttribute("data-step", "3")
  await expect
    .poll(() => sheetLayout(dialog))
    .toEqual({
      titleTop: newLayout.titleTop,
      bottomGap: 0,
    })
  await dialog.getByLabel("Task title").fill("Play tennis")
  await dialog.getByRole("button", { name: "Anytime" }).click()
  await dialog.getByRole("button", { name: "Save changes" }).click()
  await expect(dialog).toHaveCount(0)
  await page.goto("/today")
  const updated = page.getByRole("article", {
    name: "Play tennis",
    exact: true,
  })
  await expect(
    updated.getByRole("button", { name: "Edit task Play tennis" }),
  ).toBeVisible()
  await page.setViewportSize({ width: 390, height: 820 })
  await updated.getByRole("button", { name: "Edit task Play tennis" }).click()
  await expect(dialog.getByRole("button", { name: "Anytime" })).toHaveAttribute(
    "aria-pressed",
    "true",
  )
  await dialog.getByRole("button", { name: "Tomorrow", exact: true }).click()
  await expect(dialog).toHaveAttribute("data-step", "3")
  const moreOptions = dialog
    .locator("summary")
    .filter({ hasText: "More options" })
  const repeat = dialog.getByRole("combobox", { name: "Repeat" })
  const save = dialog.getByRole("button", { name: "Save changes" })
  await expect(repeat).toBeHidden()
  await expect
    .poll(async () => {
      const options = await moreOptions.boundingBox()
      const button = await save.boundingBox()
      return button && options
        ? button.y - options.y - options.height
        : Infinity
    })
    .toBeLessThan(28)

  await page.setViewportSize({ width: 320, height: 505 })
  await moreOptions.scrollIntoViewIfNeeded()
  const body = dialog.locator(".today-sheet__body")
  const before = await body.evaluate((node) => node.scrollTop)
  await moreOptions.click()
  await expect(repeat).toBeVisible()
  await expect
    .poll(() => body.evaluate((node) => node.scrollTop))
    .toBeGreaterThan(before)
  await expect
    .poll(async () => {
      const field = await repeat.boundingBox()
      const button = await save.boundingBox()
      return field && button ? button.y - field.y - field.height : -Infinity
    })
    .toBeGreaterThanOrEqual(0)

  await dialog
    .getByRole("combobox", { name: "Priority" })
    .selectOption("critical")
  await expect(
    dialog.getByRole("button", { name: "Edit all details" }),
  ).toHaveCount(0)
  await expect(dialog.getByRole("combobox", { name: "Priority" })).toBeVisible()
  await expect(
    dialog.getByRole("button", { name: "Tomorrow", exact: true }),
  ).toHaveAttribute("aria-pressed", "true")
  await dialog.getByRole("button", { name: "Close editor" }).click()
  await expect(dialog).toHaveCount(0)
  await expect(
    updated.getByRole("button", { name: "Edit task Play tennis" }),
  ).toBeVisible()
  await expect(updated).toHaveAttribute("data-priority", "medium")
  await expect(task).toHaveCount(0)

  await openOfflineStorage(page)
  await page.getByLabel("Create offline passcode").fill("offline-test-passcode")
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page.getByRole("button", { name: "Enable encrypted offline data" }).click(),
  ])
  await page.goto("/today")
  await page.getByLabel("Offline data passcode").fill("offline-test-passcode")
  await page.getByRole("button", { name: "Unlock offline data" }).click()
  await expect(page.getByText("Offline data unlocked")).toBeVisible()
  await context.setOffline(true)
  await updated.getByRole("button", { name: "Edit task Play tennis" }).click()
  await dialog.getByLabel("Task title").fill("Tennis practice")
  await dialog.getByRole("button", { name: "Save changes" }).click()
  await expect(page.getByText(/1 change queued/u)).toBeVisible()
  await expect(updateNotice).toHaveCount(0)
  await expect(
    page.getByRole("article", { name: "Tennis practice" }),
  ).toBeVisible()
  const replay = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/offline/mutations") &&
      response.request().method() === "POST",
    { timeout: 45000 },
  )
  await context.setOffline(false)
  // Reconnecting to the development server may reload the page, which
  // locks the local queue until its owner supplies the passcode again.
  const locked = page.getByLabel("Offline data passcode")
  const outcome = await Promise.race([
    replay.then(() => "synced"),
    locked
      .waitFor({ state: "visible", timeout: 30000 })
      .then(() => "locked")
      .catch(() => "timeout"),
  ])
  if (outcome === "locked") {
    await locked.fill("offline-test-passcode")
    await page.getByRole("button", { name: "Unlock offline data" }).click()
  }
  expect((await replay).ok()).toBe(true)
  await expect(page.getByText(/1 change queued/u)).toHaveCount(0)
  await page.reload()
  await expect(
    page.getByRole("article", { name: "Tennis practice" }),
  ).toHaveCount(1)
  await expect(updated).toHaveCount(0)
})
