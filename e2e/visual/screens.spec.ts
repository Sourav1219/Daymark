import { expect, test } from "@playwright/test"

/**
 * Public screens only: they need no account, so this never writes to the
 * database. Add a route here when a new public screen should be protected.
 */
const screens = [
  { name: "welcome", path: "/sign-in" },
  { name: "sign-up", path: "/sign-up" },
  { name: "forgot-password", path: "/forgot-password" },
  { name: "about", path: "/about" },
  { name: "contact", path: "/contact" },
  { name: "terms", path: "/terms" },
  { name: "privacy", path: "/privacy" },
  { name: "not-found", path: "/this-page-does-not-exist" },
] as const

for (const screen of screens) {
  test(`${screen.name} looks the same`, async ({ page }) => {
    // Looping animations would make every capture different; reduced motion
    // renders each screen in its settled, still state.
    await page.emulateMedia({ reducedMotion: "reduce" })
    await page.goto(screen.path, { waitUntil: "networkidle" })
    await page.evaluate(() => document.fonts.ready)
    // Next's dev overlay badge is not part of the product.
    await page.addStyleTag({
      content:
        "nextjs-portal, [data-nextjs-toast] { display: none !important }",
    })

    await expect(page).toHaveScreenshot(`${screen.name}.png`, {
      fullPage: true,
    })
  })
}
