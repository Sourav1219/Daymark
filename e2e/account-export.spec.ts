import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test("downloads the signed-in account JSON and rejects an unrelated session marker", async ({
  page,
}) => {
  const email = `export-${randomUUID()}@example.com`
  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Export Tester")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill("PrivateAccount1234!")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await page.goto("/profile/data")
  const response = await page.request.post(
    "/api/account/export?scope=another-session",
  )
  expect(response.status()).toBe(403)
  await page.getByRole("button", { name: /Download my data/u }).click()
  await page.getByRole("button", { name: "Prepare export" }).click()
  const download = page.waitForEvent("download")
  await page.getByRole("button", { name: "Download JSON" }).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^traketo-export-.*\.json$/u)
  expect(await file.failure()).toBeNull()
  const json = JSON.parse(await readFile(await file.path(), "utf8"))
  expect(json.account.email).toBe(email)
  expect(json.exportMetadata.partialSections).toEqual([])
  expect(json.sessions).toContainEqual(
    expect.objectContaining({ isCurrent: true }),
  )
  for (const session of json.sessions)
    expect(session).not.toHaveProperty("token")
})
