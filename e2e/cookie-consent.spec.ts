import { expect, test } from "@playwright/test"

const consentCookieName = "traketo_cookie_consent"

test.beforeEach(async ({ context, page }) => {
  await page.setViewportSize({ height: 844, width: 390 })
  await context.clearCookies()
})

test("offers equal consent choices to a first-time visitor", async ({
  page,
}) => {
  await page.goto("/login")

  await expect(page).toHaveURL(/\/login$/)
  const consentDialog = page.getByRole("dialog", {
    name: "Cookies & privacy",
  })
  await expect(consentDialog).toBeVisible()
  await expect(
    consentDialog.getByRole("button", { name: "Accept all" }),
  ).toBeVisible()
  await expect(
    consentDialog.getByRole("button", { name: "Essential only" }),
  ).toBeVisible()
})

test("allows opening cookie preferences on demand from the privacy page", async ({
  context,
  page,
}) => {
  await page.goto("/privacy")

  const initialDialog = page.getByRole("dialog", {
    name: "Cookies & privacy",
  })
  await initialDialog.getByRole("button", { name: "Essential only" }).click()
  await expect(initialDialog).toBeHidden()

  await page.getByRole("link", { name: "Consent & Record" }).click()
  await expect(page).toHaveURL(/\/privacy\/consent$/u)
  await page.getByRole("button", { name: "Cookie Preferences" }).click()
  const consentDialog = page.getByRole("dialog", {
    name: "Manage cookie choices",
  })
  await expect(consentDialog).toBeVisible()
  await expect(
    consentDialog.getByRole("button", { name: "Save choices" }),
  ).toBeVisible()
  await expect(
    consentDialog.getByRole("button", {
      name: "Essential cookies only (withdraw consent)",
    }),
  ).toBeVisible()

  await consentDialog
    .getByRole("button", {
      name: "Essential cookies only (withdraw consent)",
    })
    .click()
  await expect(consentDialog).toBeHidden()

  await expect
    .poll(async () => {
      const consentCookie = (await context.cookies()).find(
        ({ name }) => name === consentCookieName,
      )
      return consentCookie?.value
    })
    .toBe("v1.essential")
})

test("welcome cookie choices share the sheet and restore the sign-up state", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/sign-in")
  await page.getByRole("button", { name: "Skip", exact: true }).click()
  const terms = page.locator("#welcome-terms")
  await terms.focus()
  await terms.press("Space")
  await expect(terms).toBeChecked()
  const settings = page.getByRole("button", { name: "Cookie settings" })
  await settings.focus()
  await settings.scrollIntoViewIfNeeded()
  const welcome = page.locator(".wl-sheet__welcome")
  const scrollTop = await welcome.evaluate((el) => el.scrollTop)
  await settings.press("Enter")
  const sheet = page.locator(".wl-sheet")
  const choices = sheet.getByRole("dialog", { name: "Manage cookie choices" })
  await expect(choices).toBeVisible()
  await expect(page.locator(".cookie-sheet__overlay")).toHaveCount(0)
  await expect(welcome).toHaveCSS("opacity", "0")
  await expect
    .poll(() => choices.boundingBox())
    .toEqual(await sheet.boundingBox())
  await choices.getByRole("checkbox").click()
  await page.keyboard.press("Escape")
  await expect(settings).toBeFocused()
  await expect(terms).toBeChecked()
  expect(await welcome.evaluate((el) => el.scrollTop)).toBe(scrollTop)
  await settings.click()
  await expect(choices.getByRole("checkbox")).not.toBeChecked()
  await choices.getByRole("button", { name: "Back to welcome" }).click()
  await expect(settings).toBeFocused()
})
