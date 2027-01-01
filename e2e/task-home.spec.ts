import { addTask } from "./helpers/home-tasks"
import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test("shows a newly created flexible task on the current Home day", async ({
  page,
}) => {
  const title = `Home task ${randomUUID().slice(0, 8)}`

  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Home Task E2E")
  await page.getByLabel("Email").fill(`home-task-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)

  await page.goto("/today?date=2026-08-13")
  await page.goto("/quests")
  await expect(page).toHaveURL(/\/today$/u)
  await page.waitForLoadState("networkidle")
  await addTask(page, title)

  const toggle = page.getByRole("button", { name: "Search and filter tasks" })
  await toggle.click()
  const search = page.getByRole("searchbox", { name: "Search tasks" })
  await expect(search).toBeFocused()
  let searchRequests = 0
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.headers()["next-action"] &&
      request.postData()?.includes("missing-" + title)
    )
      searchRequests++
  })
  await search.fill("missing-" + title)
  await search.press("Enter")
  await expect(page.getByText(/No tasks matching/u)).toBeVisible()
  await expect.poll(() => searchRequests).toBe(1)
  // Wait through the next debounce window to detect a route invalidation loop.
  await page.waitForTimeout(800)
  expect(searchRequests).toBe(1)
  await search.press("Escape")
  await expect(search).toBeHidden()
  await expect(toggle).toBeFocused()
  await expect(page.getByRole("article", { name: title })).toBeVisible()
})
