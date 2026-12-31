import { randomUUID } from "node:crypto"

import { expect, test, type BrowserContext, type Page } from "@playwright/test"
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

/** Outside a room, Study together is one row that opens a sheet. */
async function openStudyTogether(page: Page) {
  await page.getByRole("button", { name: /^Study together/u }).click()
  return page.getByRole("dialog", { name: "Study together" })
}

async function openJoin(page: Page) {
  const sheet = await openStudyTogether(page)
  await sheet.getByRole("tab", { name: "Join with a code" }).click()
  return sheet
}

/** Room activity sits folded under its latest line. */
async function openActivity(page: Page) {
  const activity = page.locator(".gs-room .gs-activity")
  if ((await activity.getAttribute("open")) === null) {
    await activity.locator("summary").click()
  }
}

async function register(page: Page, name: string) {
  await page.goto("/sign-up", { waitUntil: "networkidle" })
  await page.getByLabel("Name").fill(name)
  await page.getByLabel("Email").fill(`group-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await expect(page.locator("#termsAccepted")).toBeChecked()
  await expect(page.locator("#privacyNoticeAcknowledged")).toBeChecked()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)
  await page.goto("/timer")
}

/** A person in the room, shown by first name. */
function participant(page: Page, name: string) {
  return page
    .locator(".gs-people li")
    .filter({ hasText: name.split(/\s+/u)[0] ?? name })
}

test("keeps every Group Study participant independent", async ({ browser }) => {
  test.setTimeout(180_000)
  const contexts: BrowserContext[] = []
  const consoleErrors: string[] = []

  async function member(name: string) {
    const context = await browser.newContext({
      locale: "en-IN",
      timezoneId: "Asia/Kolkata",
    })
    contexts.push(context)
    const page = await context.newPage()
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text())
    })
    await register(page, name)
    return page
  }

  try {
    const first = await member("First Study Member")
    const second = await member("Second Study Member")

    const startSheet = await openStudyTogether(first)
    await startSheet.getByLabel("Room name").fill("Systems room")
    await startSheet.getByLabel("What you'll study").fill("Operating systems")
    await startSheet.getByRole("button", { name: "Start room" }).click()
    await expect(
      first.getByRole("button", { name: "Pause", exact: true }),
    ).toBeVisible()
    await expect(
      first.getByRole("dialog", { name: "Timer started!" }),
    ).toHaveCount(0)
    const joinCode = await first.locator(".gs-invite__code").textContent()
    expect(joinCode).toMatch(/^[23456789A-HJ-NP-Z]{8}$/u)

    const joinSheet = await openJoin(second)
    await joinSheet.getByLabel("Room code").fill(joinCode ?? "")
    await joinSheet.getByRole("button", { name: "Join room" }).click()
    await expect(
      second.getByRole("button", { name: "Pause", exact: true }),
    ).toBeVisible()
    await expect(
      second.getByRole("dialog", { name: "Timer started!" }),
    ).toHaveCount(0)

    await first.bringToFront()
    await expect(participant(first, "Second Study Member")).toBeVisible({
      timeout: 7_000,
    })
    await expect(participant(second, "First Study Member")).toBeVisible()
    await expect(second.getByText("Live · 2 of 8")).toBeVisible()
    await expect(
      first.getByRole("button", { name: "Manage room" }),
    ).toBeVisible()
    await expect(
      second.getByRole("button", { name: "Manage room" }),
    ).toHaveCount(0)

    await first.getByRole("button", { name: "Manage room" }).click()
    const manage = first.getByRole("dialog", { name: "Manage room" })
    await manage.getByLabel("Room name").fill("Deep work room")
    await manage
      .getByLabel("What you're studying")
      .fill("Operating systems review")
    for (let step = 0; step < 3; step++) {
      await manage.getByRole("button", { name: "Fewer people" }).click()
    }
    await manage.getByRole("button", { name: "Save changes" }).click()
    await expect(
      first.getByRole("heading", { name: "Deep work room" }),
    ).toBeVisible()

    // Saving a new room version remounts ActiveRoom and closes its sheet.
    // Reopen it to check the persisted settings after each separate update.
    const manageButton = first.getByRole("button", { name: "Manage room" })
    await manageButton.click()
    await expect(manage.getByLabel("Room name")).toHaveValue("Deep work room")
    await expect(manage.getByLabel("What you're studying")).toHaveValue(
      "Operating systems review",
    )
    const askFirst = manage.getByRole("switch", { name: "Ask before joining" })
    for (const expected of ["true", "false"]) {
      await askFirst.click()
      await expect(manage).toBeHidden()
      await manageButton.click()
      await expect(askFirst).toHaveAttribute("aria-checked", expected)
    }
    await manage.getByRole("button", { name: "Make a new join code" }).click()
    await expect(manage).toBeHidden()
    await expect(first.locator(".gs-code-row strong")).toHaveText(
      /^[23456789A-HJ-NP-Z]{8}$/u,
    )
    await expect(first.locator(".gs-code-row strong")).not.toHaveText(
      joinCode ?? "",
    )

    const secondTimer = second.getByRole("timer")
    const secondBeforePause = clockSeconds(await secondTimer.textContent())
    await first.getByRole("button", { name: "Pause" }).click()
    await expect(
      first.getByRole("button", { name: "Resume", exact: true }),
    ).toBeVisible()
    await expect(
      first.getByRole("dialog", { name: "Timer paused!" }),
    ).toHaveCount(0)

    await second.bringToFront()
    await expect(participant(second, "First Study Member")).toContainText(
      "Paused",
      { timeout: 7_000 },
    )
    await openActivity(second)
    await expect(
      second.getByText(/First Study Member paused their timer/u),
    ).toBeVisible()
    await expect
      .poll(async () => clockSeconds(await secondTimer.textContent()))
      .toBeLessThan(secondBeforePause)

    const firstPausedAt = clockSeconds(
      await first.getByRole("timer").textContent(),
    )
    await first.waitForTimeout(1_200)
    expect(clockSeconds(await first.getByRole("timer").textContent())).toBe(
      firstPausedAt,
    )

    await first.getByRole("button", { name: "Resume" }).click()
    await second.bringToFront()
    await expect(participant(second, "First Study Member")).toContainText(
      "Focusing",
      { timeout: 7_000 },
    )
    await openActivity(second)
    await expect(
      second.getByText(/First Study Member resumed their timer/u),
    ).toBeVisible()

    const secondBeforeLeave = clockSeconds(await secondTimer.textContent())
    await first.getByRole("button", { name: "Leave room" }).click()
    await first
      .getByRole("dialog", { name: /^Leave /u })
      .getByRole("button", { name: "Leave room" })
      .click()
    await expect(
      first.getByRole("dialog", { name: "Session complete!" }),
    ).toBeVisible()
    await first.getByRole("button", { name: "Continue" }).click()

    await expect(second.getByText("Live · just you")).toBeVisible({
      timeout: 7_000,
    })
    await expect(participant(second, "First Study Member")).toHaveCount(0)
    await openActivity(second)
    await expect(
      second.getByText(/First Study Member stopped and left the room/u),
    ).toBeVisible()
    await expect
      .poll(async () => clockSeconds(await secondTimer.textContent()))
      .toBeLessThan(secondBeforeLeave)

    await second.getByRole("button", { name: "Leave room" }).click()
    await second
      .getByRole("dialog", { name: /^Leave /u })
      .getByRole("button", { name: "Leave room" })
      .click()
    await expect(
      second.getByRole("dialog", { name: "Session complete!" }),
    ).toBeVisible()
    await second.getByRole("button", { name: "Continue" }).click()
    await expect(
      second.getByRole("button", { name: /^Study together/u }),
    ).toBeVisible()
    const pastRoom = second
      .locator(".gs-history__room")
      .filter({ hasText: "Operating systems" })
    await expect(pastRoom).toBeVisible()
    await pastRoom.locator("summary").click()
    await expect(
      pastRoom.getByText("Focus, all", { exact: true }),
    ).toBeVisible()
    await expect(
      pastRoom.getByText(/First Study Member paused their timer/u),
    ).toBeVisible()

    const rejoin = await openJoin(first)
    await rejoin.getByLabel("Room code").fill(joinCode ?? "")
    await rejoin.getByRole("button", { name: "Join room" }).click()
    await expect(
      first.getByText("That Group Study code is not active."),
    ).toBeVisible()

    await first.keyboard.press("Escape")
    await expect(rejoin).toBeHidden()
    await first.getByRole("link", { name: "Progress" }).click()
    await expect(first).toHaveURL("/progress")
    await expect(
      first.getByText("Operating systems", { exact: true }),
    ).toHaveCount(0)
    await expect(
      first.getByText("Operating systems review", { exact: true }),
    ).toHaveCount(0)
    expect(consoleErrors).toEqual([])
  } finally {
    await Promise.all(contexts.map((context) => context.close()))
  }
})
