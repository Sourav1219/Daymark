import { addTask, deleteTask } from "./helpers/home-tasks"
import { openOfflineStorage } from "./helpers/home-tasks"
import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test("queues encrypted offline edits and a dependent deletion", async ({
  page,
}) => {
  test.setTimeout(120_000)

  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Offline Editor")
  await page.getByLabel("Email").fill(`offline-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)
  await addTask(page, "Offline draft")

  // Enable and unlock only after the online fixture exists. From this point
  // onward navigation stays client-side so the non-extractable session key is
  // retained while the offline mutations are queued and replayed.
  await openOfflineStorage(page)
  await page.getByLabel("Create offline passcode").fill("offline-test-passcode")
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page.getByRole("button", { name: "Enable encrypted offline data" }).click(),
  ])
  await page.goto("/today")
  await expect(page).toHaveURL(/\/today$/u)
  await page.getByLabel("Offline data passcode").fill("offline-test-passcode")
  await page.getByRole("button", { name: "Unlock offline data" }).click()
  await expect(page.getByText("Offline data unlocked")).toBeVisible()
  const quest = page.getByRole("article", { name: "Offline draft" })
  await expect(quest).toBeVisible()
  await quest.getByRole("button", { name: "Edit task Offline draft" }).click()
  const editForm = page.getByRole("dialog", { name: "Edit task" })
  await editForm.getByLabel("Task title").fill("Offline draft updated")

  await page.evaluate(() => {
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    })
    window.dispatchEvent(new Event("offline"))
  })
  await expect.poll(() => page.evaluate(() => navigator.onLine)).toBe(false)
  await expect(
    page.getByText(/Offline — recent tasks remain available/u),
  ).toBeVisible()
  await editForm.getByRole("button", { name: "Save changes" }).click()
  await expect(page.getByText(/1 change queued/u)).toBeVisible()
  await deleteTask(page, "Offline draft updated")
  await expect(page.getByText(/2 changes queued/u)).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Review offline conflicts" }),
  ).toHaveCount(0)
})
