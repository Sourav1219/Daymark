import { randomUUID } from "node:crypto"

import { expect, test } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test.use({ locale: "en-IN", timezoneId: "Asia/Kolkata" })

/** Seconds shown by the timer: "25:00", "1:05:12" or "+02:14". */
function clockSeconds(value: string | null) {
  const clock = value?.match(/\d{1,2}(?::\d{2}){1,2}/u)?.[0] ?? "00:00"
  return clock
    .split(":")
    .map(Number)
    .reduce((total, part) => total * 60 + part, 0)
}

test("room code entry keeps an iOS-safe font size without viewport zoom", async ({
  page,
}) => {
  await page.setViewportSize({ height: 844, width: 390 })
  await page.goto("/~offline")

  const fontSize = await page.evaluate(() => {
    const form = document.createElement("form")
    form.className = "group-study__form"

    const input = document.createElement("input")
    input.className = "group-study__code-input"
    form.append(input)
    document.body.append(form)

    const computedFontSize = Number.parseFloat(
      window.getComputedStyle(input).fontSize,
    )
    form.remove()
    return computedFontSize
  })

  expect(fontSize).toBeGreaterThanOrEqual(16)
})

test("runs, pauses, resumes, edits, isolates history, and pauses on close", async ({
  context,
  page,
}) => {
  const email = `timer-${randomUUID()}@example.com`
  const password = "correct-horse-battery-staple"
  const consoleErrors: string[] = []
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text())
  })

  await page.goto("/sign-up")
  await page.getByLabel("Name").fill("Timer Operator")
  await page.getByLabel("Email").fill(email)
  await page.getByLabel("Password", { exact: true }).fill(password)
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)

  const primaryLinks = page
    .getByRole("navigation", { name: "Primary navigation" })
    .getByRole("link")
  await expect(primaryLinks).toHaveText([
    "Home",
    "Timer",
    "Progress",
    "Profile",
  ])
  await page.getByRole("link", { name: "Timer", exact: true }).click()
  await expect(page).toHaveURL(/\/timer$/u)
  await expect(
    page.getByRole("heading", { name: "Timer", exact: true }),
  ).toBeVisible()
  await expect(page.locator("[data-nextjs-dialog]")).toHaveCount(0)

  const stopwatch = page.getByRole("radio", { name: "Stopwatch" })
  await stopwatch.check()
  // An implicit end grid line can stretch the pill across the whole track.
  await expect
    .poll(() =>
      stopwatch.evaluate((button) => {
        const track = button.parentElement!
        const pill = getComputedStyle(track, "::before")
        return Math.abs(
          parseFloat(pill.width) - button.getBoundingClientRect().width,
        )
      }),
    )
    .toBeLessThan(1)
  await page.getByLabel("Session subject").fill("Deep work")
  await page
    .getByRole("button", { name: "Start stopwatch", exact: true })
    .click()
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("dialog", { name: "Timer started!" }),
  ).toHaveCount(0)
  await expect(
    page.getByText("Deep work", { exact: true }).first(),
  ).toBeVisible()

  const timer = page.getByRole("timer")
  const beforeBackground = clockSeconds(await timer.textContent())
  const backgroundPage = await context.newPage()
  await backgroundPage.goto("/profile")
  await backgroundPage.bringToFront()
  await backgroundPage.waitForTimeout(1_500)
  await page.bringToFront()
  await expect
    .poll(async () => clockSeconds(await timer.textContent()))
    .toBeGreaterThan(beforeBackground)

  await page.getByRole("button", { name: "Pause" }).click()
  await expect(
    page.getByRole("button", { name: "Resume", exact: true }),
  ).toBeVisible()
  await expect(page.getByRole("dialog", { name: "Timer paused!" })).toHaveCount(
    0,
  )
  await expect(page.getByRole("button", { name: "Resume" })).toBeVisible()
  const pausedAt = clockSeconds(await timer.textContent())
  await page.waitForTimeout(1_250)
  expect(clockSeconds(await timer.textContent())).toBe(pausedAt)

  await page.getByRole("button", { name: "Resume" }).click()
  await expect(page.getByRole("button", { name: "Pause" })).toBeVisible()
  await expect
    .poll(async () => clockSeconds(await timer.textContent()))
    .toBeGreaterThan(pausedAt)

  await page.getByRole("button", { name: "Edit subject Deep work" }).click()
  await page.getByLabel("Edit session subject").fill("Algorithms")
  await page.getByRole("button", { name: "Save subject" }).click()
  await expect(
    page.getByText("Algorithms", { exact: true }).first(),
  ).toBeVisible()

  await page.getByRole("button", { name: "Finish" }).click()
  await expect(
    page.getByRole("dialog", { name: "Session complete!" }),
  ).toBeVisible()
  await expect(page.getByText("Session saved to Timer history")).toHaveCount(0)
  await page.getByRole("button", { name: "Continue" }).click()
  await expect(
    page.getByRole("button", { name: "Start stopwatch", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "Today's sessions" }),
  ).toBeVisible()
  const history = page.getByRole("region", { name: "Today's sessions" })
  await expect(history.getByText("Algorithms", { exact: true })).toBeVisible()
  await expect(
    history.getByRole("button", { name: "Start again: Algorithms" }),
  ).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Edit subject Algorithms" }),
  ).toHaveCount(0)

  await page.getByRole("link", { name: "Progress" }).click()
  await expect(page.getByRole("heading", { name: "Recent wins" })).toBeVisible()
  await expect(page.getByText("Algorithms", { exact: true })).toHaveCount(0)

  await page.getByRole("link", { name: "Timer", exact: true }).click()
  await page.getByRole("radio", { name: "Stopwatch" }).check()
  await page.getByLabel("Session subject").fill("Close boundary")
  await page
    .getByRole("button", { name: "Start stopwatch", exact: true })
    .click()
  await expect(
    page.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible()
  await expect(
    page.getByRole("dialog", { name: "Timer started!" }),
  ).toHaveCount(0)
  await expect(
    page.getByText("Close boundary", { exact: true }).first(),
  ).toBeVisible()

  // A read-only observer must not pause or auto-resume the owner's timer.
  await backgroundPage.goto("/timer")
  await expect(
    backgroundPage.getByRole("button", { name: "Pause", exact: true }),
  ).toBeVisible()
  expect(
    await backgroundPage.evaluate(() =>
      sessionStorage.getItem("traketo.active-timer-session"),
    ),
  ).toBeNull()
  await backgroundPage.bringToFront()
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pagehide")),
  )
  await page.close({ runBeforeUnload: true })
  // The exit beacon can finish after the next page's initial server read.
  await expect(async () => {
    await backgroundPage.goto("/timer")
    await expect(
      backgroundPage.getByRole("button", { name: "Resume", exact: true }),
    ).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 15_000 })
  await expect(
    backgroundPage
      .getByRole("main")
      .getByText("Close boundary", { exact: true }),
  ).toBeVisible()
  expect(consoleErrors).toEqual([])
})
