import { addTask, deleteTask } from "./helpers/home-tasks"
import { expect, test } from "@playwright/test"
import { randomUUID } from "node:crypto"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test.describe.configure({ mode: "serial" })

test.describe("Phase 7 — Database, Data Isolation & Privacy Audit", () => {
  test.setTimeout(120_000)

  // ─── 1. CROSS-TENANT DATA ISOLATION (USER A vs USER B) ───
  test("1. Cross-Tenant Isolation: User B Cannot Access User A's Quests", async ({
    browser,
  }) => {
    // 1.1 Register User A in Context A
    const contextA = await browser.newContext()
    const pageA = await contextA.newPage()

    const emailA = `tenant-a-${randomUUID().slice(0, 8)}@example.com`
    const passwordA = "ValidPassword1234!"

    await pageA.goto("/sign-up")
    await pageA.getByLabel("Name").fill("Tenant User A")
    await pageA.getByLabel("Email").fill(emailA)
    await pageA.getByLabel("Password", { exact: true }).fill(passwordA)
    await pageA.locator("#termsAccepted").check()
    await pageA.locator("#privacyNoticeAcknowledged").check()
    await pageA.getByRole("button", { name: "Create" }).click()
    await completeEmailVerification(pageA)
    await expect(pageA).toHaveURL(/\/today$/u)

    // User A creates a confidential task
    const confidentialTitle = `Confidential Strategy Task ${randomUUID().slice(0, 6)}`
    await addTask(pageA, confidentialTitle)

    // 1.2 Register User B in Context B (Separate Tenant)
    const contextB = await browser.newContext()
    const pageB = await contextB.newPage()

    const emailB = `tenant-b-${randomUUID().slice(0, 8)}@example.com`
    const passwordB = "ValidPassword1234!"

    await pageB.goto("/sign-up")
    await pageB.getByLabel("Name").fill("Tenant User B")
    await pageB.getByLabel("Email").fill(emailB)
    await pageB.getByLabel("Password", { exact: true }).fill(passwordB)
    await pageB.locator("#termsAccepted").check()
    await pageB.locator("#privacyNoticeAcknowledged").check()
    await pageB.getByRole("button", { name: "Create" }).click()
    await completeEmailVerification(pageB)
    await expect(pageB).toHaveURL(/\/today$/u)

    await pageB.goto("/today", { waitUntil: "networkidle" })
    await expect(pageB.locator(".today-page")).toBeVisible()
    // User A's task MUST NOT be visible in User B's workspace
    await expect(pageB.getByText(confidentialTitle)).toHaveCount(0)

    await contextA.close()
    await contextB.close()
  })

  // ─── 2. SOFT-DELETE ISOLATION (TRASH LIFECYCLE) ───
  test("2. Soft-Delete Isolation: Trashed Tasks Excluded from Active Views", async ({
    page,
  }) => {
    const email = `soft-del-${randomUUID().slice(0, 8)}@example.com`
    const password = "ValidPassword1234!"

    await page.goto("/sign-up")
    await page.getByLabel("Name").fill("Delete Tester")
    await page.getByLabel("Email").fill(email)
    await page.getByLabel("Password", { exact: true }).fill(password)
    await page.locator("#termsAccepted").check()
    await page.locator("#privacyNoticeAcknowledged").check()
    await page.getByRole("button", { name: "Create" }).click()
    await completeEmailVerification(page)

    // Create a task
    const taskTitle = `Ephemeral Task ${randomUUID().slice(0, 6)}`
    const questCard = await addTask(page, taskTitle)
    await deleteTask(page, taskTitle)

    // Task must immediately vanish from active view
    await expect(questCard).toBeHidden()

    // Task must also be absent on /today
    await page.goto("/today")
    await page.waitForLoadState("networkidle")
    await expect(page.getByText(taskTitle)).toHaveCount(0)

    await page.goto("/trash")
    const trashedCard = page.getByRole("article", { name: taskTitle })
    await expect(trashedCard).toBeVisible({ timeout: 15_000 })
  })
})
