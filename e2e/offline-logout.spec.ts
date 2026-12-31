import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

for (const disconnected of [true, false])
  test(
    disconnected
      ? "locks pending work offline, ends the session on reconnect and syncs after the owner unlocks"
      : "syncs unlocked work before online sign-out",
    async ({ page, context }) => {
      test.setTimeout(120_000)

      await page.goto("/sign-up")
      await page.getByLabel("Name").fill("Offline Editor")
      const email = `offline-${randomUUID()}@example.com`
      await page.getByLabel("Email").fill(email)
      await page
        .getByLabel("Password", { exact: true })
        .fill("correct-horse-battery-staple")
      await page.locator("#termsAccepted").check()
      await page.locator("#privacyNoticeAcknowledged").check()
      await page.getByRole("button", { name: "Create" }).click()
      await completeEmailVerification(page)
      await expect(page).toHaveURL(/\/today$/u)
      await page.goto("/quests")

      await page.goto("/settings")
      await page
        .getByLabel("Create offline passcode")
        .fill("offline-test-passcode")
      await Promise.all([
        page.waitForNavigation({ waitUntil: "domcontentloaded" }),
        page
          .getByRole("button", { name: "Enable encrypted offline data" })
          .click(),
      ])
      await page.goto("/quests?view=all")
      await expect(page).toHaveURL(/\/quests\?view=all$/u)
      await page
        .getByLabel("Offline data passcode")
        .fill("offline-test-passcode")
      await page.getByRole("button", { name: "Unlock offline data" }).click()
      await expect(page.getByText("Offline data unlocked")).toBeVisible()
      await page.evaluate(() => {
        Object.defineProperty(navigator, "onLine", {
          configurable: true,
          value: false,
        })
        window.dispatchEvent(new Event("offline"))
      })
      await page.getByRole("button", { name: "New task", exact: true }).click()
      const sheet = page.getByRole("dialog", { name: "New task" })
      await sheet.getByLabel("Task title").fill("Recover this task")
      await sheet
        .getByRole("button", { name: "Create Task", exact: true })
        .click()
      await expect(page.getByText(/1 change queued/u)).toBeVisible()
      await page.getByRole("link", { name: "Profile", exact: true }).click()
      await expect(page).toHaveURL(/\/profile$/u)
      // The route can update while Profile is still downloading.
      const signOut = page.getByRole("button", {
        name: "Sign out",
        exact: true,
      })
      await expect(signOut).toBeVisible()
      if (disconnected) await context.setOffline(true)
      // Restore the browser's real connection state before signing out.
      await page.evaluate(() => Reflect.deleteProperty(navigator, "onLine"))
      await signOut.click()
      if (disconnected) {
        await expect(
          page.getByRole("heading", { name: "Signed out on this device" }),
        ).toBeVisible()
        await context.setOffline(false)
      }
      await expect(page).toHaveURL(/\/sign-out\?next=%2Ftoday$/u)
      expect(
        (await context.cookies()).some((c) =>
          c.name.endsWith("questly.session_token"),
        ),
      ).toBe(false)
      await page.getByRole("link", { name: "Sign in again" }).click()
      await page.getByLabel("Email").fill(email)
      await page
        .getByLabel("Password", { exact: true })
        .fill("correct-horse-battery-staple")
      await page.getByRole("button", { name: "Sign in", exact: true }).click()
      await expect(page).toHaveURL(/\/today$/u)
      await page.goto("/quests?view=all")
      if (disconnected) {
        await expect(page.getByText("Recover this task")).toHaveCount(0)
        await page
          .getByLabel("Offline data passcode")
          .fill("offline-test-passcode")
        await page.getByRole("button", { name: "Unlock offline data" }).click()
      }
      await expect(
        page.getByRole("article", { name: "Recover this task" }),
      ).toHaveCount(1)
      await page.reload()
      await expect(
        page.getByRole("article", { name: "Recover this task" }),
      ).toHaveCount(1)
    },
  )
