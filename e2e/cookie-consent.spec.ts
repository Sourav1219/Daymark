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
  // The sheet can still be settling. Compare both rectangles in the same frame.
  await expect
    .poll(() =>
      choices.evaluate((dialog) => {
        const panel = dialog.closest(".wl-sheet")!.getBoundingClientRect()
        const bounds = dialog.getBoundingClientRect()
        return (
          bounds.x === panel.x &&
          bounds.y === panel.y &&
          bounds.width === panel.width &&
          bounds.height === panel.height
        )
      }),
    )
    .toBe(true)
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

test("Contact support returns to the same welcome sheet with essential storage only", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto("/sign-in", { waitUntil: "networkidle" })
  await page.getByRole("button", { name: "Skip", exact: true }).click()
  const contact = page.getByRole("link", { name: "Contact support" })
  const sheet = page.locator(".wl-sheet__welcome")
  for (const back of ["app", "browser"]) {
    await contact.focus()
    await contact.scrollIntoViewIfNeeded()
    const offset = await sheet.evaluate((element) => element.scrollTop)
    await contact.press("Enter")
    await expect(page.locator("main.contact-page form")).toBeVisible()
    if (back === "app")
      await page.getByRole("link", { name: "Back", exact: true }).click()
    else await page.goBack()
    await expect(
      page.getByRole("heading", { name: "Create your account" }),
    ).toBeVisible()
    await expect
      .poll(() => sheet.evaluate((element) => element.scrollTop))
      .toBe(offset)
    await expect(contact).toBeInViewport()
  }
  await page.getByRole("button", { name: "See the intro" }).click()
  await expect(
    page.getByRole("button", { name: "Skip", exact: true }),
  ).toBeVisible()
})

for (const { label, path } of [
  { label: "Terms of Service", path: "/terms" },
  { label: "Privacy Notice", path: "/privacy" },
]) {
  test(`${label} returns to the welcome sheet`, async ({ context, page }) => {
    await page.goto("/sign-in")
    await context.addCookies([
      { name: consentCookieName, value: "v1.essential", url: page.url() },
    ])
    await page.getByRole("button", { name: "Skip", exact: true }).click()
    const documentLink = page.getByRole("link", { name: label, exact: true })
    for (const back of ["app", "browser"]) {
      await documentLink.click()
      await expect(page).toHaveURL(new RegExp(`${path}$`))
      const backLink = page.getByRole("link", { name: "Back", exact: true })
      await expect(backLink).toBeVisible()
      if (back === "app") await backLink.click()
      else await page.goBack()
      await expect(page).toHaveURL(/\/sign-in$/)
      await expect(
        page.getByRole("heading", { name: "Create your account" }),
      ).toBeVisible()
      await expect(documentLink).toBeInViewport()
    }
  })
}
