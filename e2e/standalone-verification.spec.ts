import { randomUUID } from "node:crypto"
import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test("standalone verification establishes the owner's sign-in password", async ({
  page,
}) => {
  const email = `verify-${randomUUID()}@example.com`
  const original = "Unfinished-registration-123"
  const chosen = "Mailbox-owner-password-456"
  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Verification Test")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(original)
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await expect(page.getByLabel("Verification code")).toBeVisible()
  await expect(page.getByLabel("Choose a password")).toHaveCount(0)
  await page.goto("/verify-email")
  await page.getByLabel("Email").fill(email)
  await page.getByRole("button", { name: "Send verification code" }).click()
  await page.getByLabel("Choose a password").fill(chosen)
  await completeEmailVerification(page)
  await page.goto("/profile")
  await page.getByRole("button", { name: "Sign out", exact: true }).click()
  await expect(page).toHaveURL(/\/sign-out/u)
  await page.getByRole("link", { name: "Sign in again" }).click()
  await page.getByLabel("Email").fill(email)
  const password = page.getByLabel("Password", { exact: true })
  const signIn = page.getByRole("button", { name: "Sign in", exact: true })
  await password.fill(original)
  await signIn.click()
  await expect(page.getByText(/Sign-in was unsuccessful/u)).toBeVisible()
  await password.fill(chosen)
  await signIn.click()
  await expect(page).toHaveURL(/\/today$/u)
})
