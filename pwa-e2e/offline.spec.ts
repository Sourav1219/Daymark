import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "../e2e/helpers/complete-email-verification"

test("installs the worker, queues offline creation, recovers, and clears private data", async ({
  context,
  page,
  request,
}) => {
  test.setTimeout(120_000)

  const manifest = await request.get("/manifest.webmanifest")
  expect(manifest.ok()).toBe(true)
  await expect(manifest.json()).resolves.toMatchObject({
    display: "standalone",
    icons: expect.arrayContaining([
      expect.objectContaining({ sizes: "192x192" }),
      expect.objectContaining({ purpose: "maskable", sizes: "512x512" }),
    ]),
    name: "Traketo — Tasks & Habits",
  })

  const email = `phase8-${Date.now()}@example.com`
  const offlinePasscode = "pwa-offline-passcode"
  const password = "OfflinePhase8!2026"
  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Offline Operator")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)

  await page.goto("/quests")
  await page.getByLabel("Task title").fill("Online cached task")
  await page.getByRole("button", { name: "Create Task", exact: true }).click()
  await page.getByRole("link", { name: "Continue" }).click()
  await expect(page).toHaveURL(/\/today\?task=/u)
  await page.goto("/quests?view=all")
  await expect(
    page.getByRole("article", { name: "Online cached task", exact: true }),
  ).toBeVisible()

  await page.goto("/settings")
  await page
    .getByLabel("Create offline passcode")
    .filter({ visible: true })
    .fill(offlinePasscode)
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page
      .getByRole("button", { name: "Enable encrypted offline data" })
      .filter({ visible: true })
      .click(),
  ])
  await page.waitForFunction(async () => {
    if (!("serviceWorker" in navigator)) return false
    await navigator.serviceWorker.ready
    return true
  })
  if (
    !(await page.evaluate(() => Boolean(navigator.serviceWorker.controller)))
  ) {
    await page.reload()
  }
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true)

  await page
    .getByLabel("Offline passcode", { exact: true })
    .fill(offlinePasscode)
  await page.getByRole("button", { name: "Unlock offline data" }).click()
  await expect(
    page.getByText("Offline data is unlocked for this browser session."),
  ).toBeVisible()
  await page.getByRole("link", { name: "Profile", exact: true }).click()
  await expect(page).toHaveURL(/\/profile$/u)
  // Use client navigation so the unlocked key stays in memory.
  await page.keyboard.press("g")
  await page.keyboard.press("q")
  await expect(page).toHaveURL(/\/quests\?view=all$/u)
  await expect(
    page.getByRole("article", { name: "Online cached task", exact: true }),
  ).toBeVisible()

  await expect
    .poll(() =>
      page.evaluate(async () => {
        return new Promise<number>((resolve, reject) => {
          const open = indexedDB.open("questly-private-offline")
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const data = open.result
            const count = data
              .transaction("snapshots")
              .objectStore("snapshots")
              .count()
            count.onsuccess = () => {
              data.close()
              resolve(count.result)
            }
            count.onerror = () => {
              data.close()
              reject(count.error)
            }
          }
        })
      }),
    )
    .toBeGreaterThan(0)

  await context.setOffline(true)
  await expect(page.getByText(/Offline — recent tasks/u)).toBeVisible()
  await page
    .getByRole("button", { name: "Complete Online cached task" })
    .click()
  await expect(
    page.getByRole("article", { name: "Online cached task", exact: true }),
  ).toHaveCount(0)
  await page.getByRole("button", { name: "New task", exact: true }).click()
  const sheet = page.getByRole("dialog", { name: "New task" })
  await sheet.getByLabel("Task title").fill("Queued offline task")
  await sheet.getByRole("button", { name: "Create Task", exact: true }).click()
  await expect(sheet).toBeHidden()
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve, reject) => {
            const request = indexedDB.open("questly-private-offline")
            request.onerror = () => reject(request.error)
            request.onsuccess = () => {
              const database = request.result
              const mutations = database
                .transaction("mutations")
                .objectStore("mutations")
                .getAll()
              mutations.onerror = () => reject(mutations.error)
              mutations.onsuccess = () => {
                database.close()
                resolve(mutations.result.length)
              }
            }
          }),
      ),
    )
    .toBe(2)
  await expect(page.getByText(/2 changes queued/u)).toBeVisible()

  await page.reload({ waitUntil: "domcontentloaded" })
  await expect(
    page.getByRole("heading", { name: "Offline Workspace" }),
  ).toBeVisible()
  await page.getByLabel("Offline passcode").fill(offlinePasscode)
  await page.getByRole("button", { name: "Unlock offline data" }).click()
  await expect(
    page.getByRole("heading", { name: "Offline Tasks", exact: true }),
  ).toBeAttached()
  await expect(
    page.getByText("Online cached task", { exact: true }),
  ).toHaveCount(0)
  await expect(
    page.getByText("Queued offline task", { exact: true }),
  ).toBeVisible()

  await context.setOffline(false)
  await expect(
    page.getByRole("heading", { name: "All tasks", exact: true }),
  ).toBeVisible()
  await page.getByLabel("Offline data passcode").fill(offlinePasscode)
  await page.getByRole("button", { name: "Unlock offline data" }).click()
  await expect(
    page.getByRole("article", { name: "Queued offline task", exact: true }),
  ).toBeVisible({ timeout: 20_000 })
  await expect(
    page.getByRole("article", { name: "Online cached task", exact: true }),
  ).toHaveCount(0)
  await expect(page.getByText(/change queued/u)).toHaveCount(0)

  await page.getByRole("link", { name: "Profile" }).click()
  await page.getByRole("button", { name: "Sign out", exact: true }).click()
  await expect(page).toHaveURL(/\/sign-out\?next=%2Ftoday$/u)
  await expect
    .poll(() =>
      page.evaluate(async () => {
        return new Promise<number>((resolve, reject) => {
          const open = indexedDB.open("questly-private-offline")
          open.onerror = () => reject(open.error)
          open.onsuccess = () => {
            const data = open.result
            const stores = Array.from(data.objectStoreNames)
            const transaction = data.transaction(stores)
            const counts = stores.map((name) =>
              transaction.objectStore(name).count(),
            )
            transaction.oncomplete = () => {
              data.close()
              resolve(counts.reduce((sum, count) => sum + count.result, 0))
            }
            transaction.onabort = () => {
              data.close()
              reject(transaction.error)
            }
          }
        })
      }),
    )
    .toBe(0)
})
