import { randomUUID } from "node:crypto"

import AxeBuilder from "@axe-core/playwright"
import { expect, test, type Page } from "@playwright/test"
import { DateTime } from "luxon"
import { completeEmailVerification } from "./helpers/complete-email-verification"

test.use({ locale: "en-IN", timezoneId: "Asia/Kolkata" })

async function registerShellUser(page: Page) {
  await page.goto("/sign-up", { waitUntil: "networkidle" })
  await page.getByLabel("Name").fill("Shell Operator")
  await page.getByLabel("Email").fill(`shell-${randomUUID()}@example.com`)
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
}

async function nameNewTask(page: Page, title: string) {
  await page.getByRole("button", { name: "New task", exact: true }).click()
  const sheet = page.getByRole("dialog", { name: "New task" })
  await sheet.getByLabel("Task title").fill(title)
  return sheet
}

test("hides the timeline label and dot while a task is swiped open", async ({
  page,
}) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await page.emulateMedia({ reducedMotion: "no-preference" })
  await registerShellUser(page)

  const title = "Review itinerary"
  const sheet = await nameNewTask(page, title)
  await sheet.getByRole("button", { name: "Create Task", exact: true }).click()
  await expect(sheet).toHaveCount(0)
  await expect(page.locator("[data-delivery]")).toHaveCount(0)

  const task = page.getByRole("article", { name: title, exact: true })
  const row = page.locator(".today-timeline__row", { has: task })
  const time = row.locator(".today-timeline__time")
  const dot = row.locator(".today-timeline__node")
  const cardTitle = task.getByRole("button", { name: `Edit task ${title}` })
  const remove = row.getByRole("button", {
    name: `Delete active task ${title}`,
  })

  async function drag(distance: number) {
    const bounds = await cardTitle.boundingBox()
    if (!bounds) throw new Error("Task title is outside the viewport")
    const x = bounds.x + bounds.width / 2
    const y = bounds.y + bounds.height / 2
    await page.mouse.move(x, y)
    await page.mouse.down()
    await page.mouse.move(x + distance, y, { steps: 8 })
  }

  await expect(time).toHaveCSS("opacity", "1")
  await drag(-72)
  await expect(time).toHaveCSS("opacity", "0")
  await expect(dot).toHaveCSS("opacity", "0")
  await page.mouse.up()
  await expect(remove).toBeVisible()
  await expect(time).toHaveCSS("opacity", "0")
  await expect(dot).toHaveCSS("opacity", "0")
  await expect(row.locator(".today-card-shell")).toHaveAttribute(
    "data-swiped",
    "true",
  )
  // Wait until the open position settles before reversing the gesture.
  await expect
    .poll(() =>
      task.evaluate(
        (card) => new DOMMatrix(getComputedStyle(card).transform).m41,
      ),
    )
    .toBeLessThanOrEqual(-59)

  await drag(72)
  await expect(time).toHaveCSS("opacity", "0")
  await page.mouse.up()
  await expect(remove).toHaveCount(0)
  await expect(time).toHaveCSS("opacity", "1")
  await expect(dot).toHaveCSS("opacity", "1")
})

test("mobile-frame shell navigation, feedback primitives, and accessibility pass", async ({
  page,
}) => {
  await registerShellUser(page)

  // The Today route leads with the hero; assert its h1 is present.
  await expect(page.getByRole("heading", { level: 1 }).first()).toBeVisible()
  await expect(
    page.getByRole("button", { name: "Open command menu" }),
  ).toHaveCount(0)
  await expect(
    page.getByRole("button", { name: /^Open notifications/u }),
  ).toHaveCount(1)
  await expect(
    page.getByRole("button", { name: /^Open notifications/u }),
  ).toBeVisible()
  await page.getByRole("button", { name: /^Open notifications/u }).click()
  const reminderDialog = page.getByRole("dialog", { name: "Notifications" })
  await expect(reminderDialog).toBeVisible()
  await expect(reminderDialog.getByText("No alerts right now")).toBeVisible()
  await page.keyboard.press("Escape")

  await page.reload()
  const skipLink = page.getByRole("link", { name: "Skip to main content" })
  await skipLink.focus()
  await expect(skipLink).toBeFocused()
  await page.keyboard.press("Enter")
  await expect(page.locator("#main-content")).toBeFocused()

  // Primary destinations live in the always-visible bottom tab bar.
  const primaryNav = page.getByRole("navigation", {
    name: "Primary navigation",
  })
  const primaryRoutes = [["Progress", "/progress", "Progress"]] as const

  for (const [label, path, heading] of primaryRoutes) {
    await primaryNav.getByRole("link", { name: label }).click()
    await expect(page).toHaveURL(new RegExp(`${path}$`, "u"))
    await expect(
      page.getByRole("heading", { level: 1, name: heading }),
    ).toBeVisible()
    await expect(
      page.getByRole("button", { name: /^Open notifications/u }),
    ).toHaveCount(0)
  }

  await page.goto("/settings")
  await expect(page).toHaveURL(/\/profile$/u)
  await expect(
    page.getByRole("heading", { name: "Profile", level: 1 }),
  ).toBeVisible()
  await expect(page.getByText("Reminder inbox", { exact: true })).toHaveCount(0)

  const accessibility = await new AxeBuilder({ page }).analyze()
  expect(accessibility.violations).toEqual([])
})

test("the mobile shell pins the outer viewport while content remains scrollable", async ({
  page,
}) => {
  await page.setViewportSize({ height: 844, width: 390 })
  await page.goto("/~offline")

  const scrollContract = await page.evaluate(() => {
    const stage = document.querySelector<HTMLElement>(".app-stage")
    const frame = document.querySelector<HTMLElement>(".device-frame")
    const main = document.querySelector<HTMLElement>(".device-main")

    if (!stage || !frame || !main) {
      throw new Error("The mobile app shell is incomplete")
    }

    window.scrollTo(0, 100)
    frame.scrollTop = 100

    return {
      documentScrollTop: document.scrollingElement?.scrollTop ?? window.scrollY,
      frameOverflow: getComputedStyle(frame).overflow,
      frameScrollTop: frame.scrollTop,
      mainOverflowY: getComputedStyle(main).overflowY,
      mainOverscrollY: getComputedStyle(main).overscrollBehaviorY,
      stageBottom: Math.round(stage.getBoundingClientRect().bottom),
      stageTop: Math.round(stage.getBoundingClientRect().top),
      viewportHeight: window.innerHeight,
    }
  })

  expect(scrollContract).toEqual({
    documentScrollTop: 0,
    frameOverflow: "clip",
    frameScrollTop: 0,
    mainOverflowY: "auto",
    mainOverscrollY: "contain",
    stageBottom: 844,
    stageTop: 0,
    viewportHeight: 844,
  })
})

test("the mobile frame and reduced motion stay usable on a small viewport", async ({
  page,
}) => {
  await page.setViewportSize({ height: 844, width: 390 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await registerShellUser(page)
  await page.goto("/today")

  const primaryNav = page.getByRole("navigation", {
    name: "Primary navigation",
  })
  await expect(primaryNav).toBeVisible()
  await primaryNav.getByRole("link", { name: "Profile" }).click()
  await expect(page.getByRole("region", { name: "Preferences" })).toBeVisible()
  await page.goto("/today")
  await expect(primaryNav).toBeVisible()

  const title = `Reduced motion Quest ${randomUUID().slice(0, 8)}`
  const createForm = await nameNewTask(page, title)
  await createForm.getByRole("button", { name: "Create Task" }).click()
  await expect(createForm).toBeHidden()
  const quest = page.getByRole("article", { name: title })
  await expect(quest).toBeVisible()
  await page.getByRole("button", { name: "Search and filter tasks" }).click()
  await page.getByRole("searchbox", { name: "Search tasks" }).fill(title)
  await expect(quest).toBeVisible()
  const complete = quest.getByRole("button", { name: "Clear " + title })
  const toastClose = page.getByRole("button", { name: "Close toast" })
  if (await toastClose.isVisible()) await toastClose.click()
  await page.mouse.move(190, 450)
  await page.mouse.wheel(0, 550)
  await complete.evaluate((button) =>
    button.scrollIntoView({ block: "center" }),
  )
  await complete.click()
  const completionDialog = page.getByRole("dialog").filter({ hasText: title })
  await expect(completionDialog).toBeVisible()
  expect(
    Number.parseFloat(
      await completionDialog.evaluate(
        (element) => getComputedStyle(element).animationDuration,
      ),
    ),
  ).toBeCloseTo(0.00001, 8)

  const animationSettings = await page.locator("body").evaluate(() => {
    const styles = getComputedStyle(document.body)
    return {
      animationIterationCount: styles.animationIterationCount,
      transitionDuration: styles.transitionDuration,
    }
  })
  expect(animationSettings.animationIterationCount).toBe("1")
  expect(Number.parseFloat(animationSettings.transitionDuration)).toBeCloseTo(
    0.00001,
    8,
  )
})

test("the Home bell surfaces a task deadline", async ({ page }) => {
  await registerShellUser(page)

  const laterTitle = `Later deadline ${randomUUID().slice(0, 8)}`
  const title = `Deadline alert ${randomUUID().slice(0, 8)}`
  const laterForm = await nameNewTask(page, laterTitle)
  await laterForm.getByRole("button", { name: "Create Task" }).click()
  await expect(laterForm).toBeHidden()

  const createForm = await nameNewTask(page, title)
  await createForm
    .getByRole("group", { name: "Day" })
    .getByRole("button", { name: "Today", exact: true })
    .click()
  const dueSoonTime = DateTime.now()
    .setZone("Asia/Kolkata")
    .plus({ minutes: 25 })
    .toFormat("HH:mm")
  const exactDueTime = createForm.getByLabel(/^Due time/u)
  await exactDueTime.fill(dueSoonTime)
  await exactDueTime.press("Tab")
  await createForm.getByRole("button", { name: "Create Task" }).click()
  await expect(createForm).toBeHidden()

  await page.goto("/today")
  const notificationButton = page.getByRole("button", {
    name: "Open notifications, 1 unread",
  })
  await expect(notificationButton).toBeVisible()
  await notificationButton.click()

  const reminderDialog = page.getByRole("dialog", { name: "Notifications" })
  const alert = reminderDialog.getByRole("article", {
    name: `${title} deadline alert`,
  })
  const deadlineCopy =
    /Ends in (?:less than a minute|(?:[1-9]|1\d|2\d) minutes)\./u
  await expect(alert).toContainText(deadlineCopy)
  await expect(reminderDialog.getByText(laterTitle)).toHaveCount(0)
  const exactTaskLink = alert.getByRole("link", { name: "Open task" })
  await expect(exactTaskLink).toHaveAttribute(
    "href",
    /\/today\?date=\d{4}-\d{2}-\d{2}&task=[0-9a-f-]{36}$/u,
  )
  await exactTaskLink.click()
  await expect(page).toHaveURL(
    /\/today\?date=\d{4}-\d{2}-\d{2}&task=[0-9a-f-]{36}$/u,
  )
  await expect(reminderDialog).toBeHidden()
  const focusedTask = page.getByRole("article", { name: title, exact: true })
  await expect(focusedTask).toBeVisible()
  await expect(focusedTask).toBeFocused()
  await expect(focusedTask).toHaveAttribute("data-glowing", "true")
  await expect
    .poll(() =>
      focusedTask.evaluate(
        (task) => getComputedStyle(task, "::after").animationName,
      ),
    )
    .toBe("today-task-sheen")
  await expect(focusedTask).toHaveAttribute("data-glowing", "false", {
    timeout: 2_500,
  })
  await expect
    .poll(() =>
      focusedTask.evaluate(
        (task) => getComputedStyle(task, "::after").animationName,
      ),
    )
    .toBe("none")
  const focusedTaskId = new URL(page.url()).searchParams.get("task")
  expect(focusedTaskId).not.toBeNull()
  const removedDetailsRoute = await page.goto(`/quests/${focusedTaskId}`)
  expect(removedDetailsRoute?.status()).toBe(404)

  await page.goto("/today")
  await page.getByRole("button", { name: /^Open notifications/u }).click()
  const reopenedDialog = page.getByRole("dialog", { name: "Notifications" })
  const reopenedAlert = reopenedDialog.getByRole("article", {
    name: `${title} deadline alert`,
  })
  await expect(reopenedAlert).toContainText(deadlineCopy)
  await page.keyboard.press("Escape")
  await expect(
    page.getByRole("button", { name: "Open notifications" }),
  ).toBeVisible()

  await page.goto("/today")
  await page.getByRole("button", { name: /^Open notifications/u }).click()
  const completionAlert = page
    .getByRole("dialog", { name: "Notifications" })
    .getByRole("article", { name: `${title} deadline alert` })
  await completionAlert.getByRole("link", { name: "Open task" }).click()
  await expect(page).toHaveURL(
    /\/today\?date=\d{4}-\d{2}-\d{2}&task=[0-9a-f-]{36}$/u,
  )

  const taskFromNotification = page.getByRole("article", {
    name: title,
    exact: true,
  })
  const completedOn = DateTime.now().setZone("Asia/Kolkata").toISODate()
  await taskFromNotification
    .getByRole("button", { name: `Clear ${title}` })
    .click()
  await expect(page).toHaveURL(/\/today\?date=\d{4}-\d{2}-\d{2}$/u)

  const completionDialog = page.getByRole("dialog").filter({ hasText: title })
  await completionDialog.getByRole("button", { name: /Continue|Done/u }).click()
  // A deadline within 25 minutes can fall on tomorrow's page. Done tasks
  // belong to the date of completion, irrespective of the scheduled day.
  if (new URL(page.url()).searchParams.get("date") !== completedOn) {
    await page.goto("/today?date=" + completedOn)
  }
  await expect(taskFromNotification).toHaveAttribute("data-status", "completed")
  await expect(
    taskFromNotification.getByLabel(`${title} completed`),
  ).toBeVisible()
  await expect(
    page.getByRole("heading", { name: "Done", exact: true }),
  ).toBeVisible()

  await page.getByRole("button", { name: /^Open notifications/u }).click()
  const refreshedInbox = page.getByRole("dialog", { name: "Notifications" })
  await expect(
    refreshedInbox.getByRole("article", {
      name: `${title} deadline alert`,
    }),
  ).toHaveCount(0)
  await expect(refreshedInbox.getByText("No alerts right now")).toBeVisible()
})

test("an active Home task can be completed without exposing Trash controls", async ({
  page,
}) => {
  await registerShellUser(page)

  const title = `Unneeded task ${randomUUID().slice(0, 8)}`
  const createForm = await nameNewTask(page, title)
  await createForm.getByRole("button", { name: "Create Task" }).click()
  await expect(createForm).toBeHidden()

  await page.goto("/today")
  const task = page.getByRole("article", { name: title, exact: true })
  const deleteTask = page.getByRole("button", {
    name: `Move ${title} to Trash`,
  })
  await expect(task).toBeVisible()
  await expect(deleteTask).toHaveCount(0)
  await task.getByRole("button", { name: `Clear ${title}` }).click()
  const completionDialog = page.getByRole("dialog").filter({ hasText: title })
  await expect(completionDialog).toBeVisible()
  await completionDialog.getByRole("button", { name: /Done|Continue/u }).click()
  await expect(task).toHaveAttribute("data-status", "completed")
  await expect(task.getByLabel(`${title} completed`)).toBeVisible()

  await page.goto("/progress")
  await expect(
    page.getByRole("progressbar", { name: "Today: 20 of 20 points" }),
  ).toBeVisible()
  await expect(
    page.getByRole("region", { name: "This week" }).getByText("20 / 20 points"),
  ).toBeVisible()
})

test("the create button responds while the save is pending and the fox waits for confirmation", async ({
  page,
}) => {
  await registerShellUser(page)
  const title = "Plan a picnic"
  const sheet = await nameNewTask(page, title)
  const submit = sheet.getByRole("button", { name: "Create Task" })
  const save = Promise.withResolvers<void>()
  let saving = false
  await page.route("**/today*", async (route) => {
    const request = route.request()
    if (request.method() === "POST" && request.postData()?.includes(title)) {
      saving = true
      await save.promise
    }
    await route.continue()
  })
  try {
    await submit.click()
    await expect.poll(() => saving).toBe(true)
    await expect(sheet.locator("form[data-saving]")).toHaveAttribute(
      "aria-busy",
      "true",
    )
    await expect(
      sheet.getByRole("button", { name: "Creating Task" }),
    ).toBeDisabled()
    await expect(page.locator("[data-delivery]")).toHaveCount(0)
  } finally {
    save.resolve()
  }
  await expect(page.locator("[data-delivery] strong")).toHaveText(title)
})

test("each successful task save shows the fox, including after a reload", async ({
  page,
}) => {
  await page.setViewportSize({ width: 393, height: 570 })
  await registerShellUser(page)
  const row = page.locator(".today-timeline__row[data-created]")
  const button = page.getByRole("button", { name: "New task", exact: true })
  const notice = page.getByText("Task added", { exact: true })
  const fox = page.locator("[data-task-fox]")
  const geometry = () =>
    page.locator("#main-content").evaluate((el) => ({
      scroll: el.scrollTop,
      height: el.scrollHeight,
      focusTop: el.querySelector(".today-focus")?.getBoundingClientRect().top,
    }))
  const expectSaved = async (title: string) => {
    const sheet = await nameNewTask(page, title)
    await sheet.getByRole("button", { name: "Create Task" }).click()
    await expect(sheet).toBeHidden()
    await expect(fox).toBeInViewport()
    await expect(notice).toBeInViewport({ ratio: 1 })
    const delivery = page.locator("[data-delivery]")
    await expect(delivery.locator("strong")).toHaveText(title)
    await expect(delivery).toHaveCSS("opacity", "1")
    await expect(row).toContainText(title)
    await expect(row).toBeInViewport({ ratio: 1 })
    await expect(button).toHaveText("New")
    await expect(page.locator("[data-sonner-toast]")).toHaveCount(0)
    const card = await row.boundingBox()
    const tabs = await page.locator(".today-controls").boundingBox()
    const nav = await button.locator(".tab-new__button").boundingBox()
    if (!card || !tabs || !nav) throw new Error("Missing timeline geometry")
    expect(card.y).toBeGreaterThanOrEqual(tabs.y + tabs.height)
    await expect(notice).toBeInViewport({ ratio: 1 })
    const popup = await notice.boundingBox()
    if (!popup) throw new Error("Missing task confirmation")
    expect(popup.x + popup.width / 2).toBeCloseTo(nav.x + nav.width / 2, 0)
    expect(popup.y).toBeGreaterThan((page.viewportSize()?.height ?? 0) / 2)
    expect(popup.y + popup.height).toBeLessThan(nav.y)
    expect(card.y + card.height).toBeLessThanOrEqual(nav.y)
    const during = await geometry()
    await expect(fox).toHaveCount(0)
    await expect(button).toHaveText("New")
    await expect(row).toHaveCount(0)
    expect(await geometry()).toEqual(during)
  }
  await expectSaved("Read 20 pages")
  expect((await geometry()).scroll).toBeGreaterThan(0)
  await page.reload()
  await expect(fox).toHaveCount(0)
  await expectSaved("Plan weekend trip")
  await page.emulateMedia({ reducedMotion: "reduce" })
  await expectSaved("Call home")

  // The confirmation never blocks the next save.
  const sheet = await nameNewTask(page, "Write notes")
  await sheet.getByRole("button", { name: "Create Task" }).click()
  await expect(fox).toBeVisible()
  await button.click()
  await expect(sheet).toBeVisible()
  await expect(fox).toHaveCount(0)
})

test("clearing Today celebrates once, even after undo and another task", async ({
  page,
}) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 320, height: 568 })
  await page.emulateMedia({ reducedMotion: "reduce" })
  await registerShellUser(page)
  async function add(title: string) {
    const sheet = await nameNewTask(page, title)
    await sheet.getByRole("button", { name: "Create Task" }).click()
    await expect(sheet).toBeHidden()
    await expect(page.locator("[data-delivery]")).toHaveCount(0)
  }
  const clear = (title: string) =>
    page.getByRole("button", { name: "Clear " + title, exact: true }).click()
  const fox = page.getByRole("dialog", { name: "You’re all caught up!" })
  const status = page.getByRole("status")

  await add("Yoga")
  await add("Reading")
  await add("Cooking")
  await clear("Yoga")
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Done", exact: true })
    .click()
  await clear("Reading")
  await expect(status.filter({ hasText: "Reading complete" })).toBeVisible()
  await expect(fox).toHaveCount(0)
  await clear("Cooking")
  await expect(fox).toContainText("3 of 3 tasks complete")
  await expect(
    fox.getByRole("button", { name: "Back to Today" }),
  ).toBeInViewport()
  await fox.getByRole("button", { name: "Undo completion" }).click()
  await expect(page.getByText("Completion undone")).toBeVisible()
  await clear("Cooking")
  await expect(status.filter({ hasText: "Cooking complete" })).toBeVisible()

  await page.reload()
  await add("Writing")
  await clear("Writing")
  await expect(status.filter({ hasText: "Writing complete" })).toBeVisible()
  await expect(fox).toHaveCount(0)
})
