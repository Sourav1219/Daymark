import { randomUUID } from "node:crypto"

import { expect, test, type Page } from "@playwright/test"
import { completeEmailVerification } from "./helpers/complete-email-verification"

async function register(page: Page, label: string) {
  await page.goto("/sign-up")
  await page.getByLabel("Name").fill(`${label} Operator`)
  await page.getByLabel("Email").fill(`${label}-${randomUUID()}@example.com`)
  await page
    .getByLabel("Password", { exact: true })
    .fill("correct-horse-battery-staple")
  await page.locator("#termsAccepted").check()
  await page.locator("#privacyNoticeAcknowledged").check()
  await page.getByRole("button", { name: "Create" }).click()
  await completeEmailVerification(page)
  await expect(page).toHaveURL(/\/today$/u)
}

async function createQuest(page: Page, title: string) {
  await page.goto("/quests")
  const form = page.locator("form", {
    has: page.getByRole("button", { name: "Create Task" }),
  })
  await form.getByLabel("Task title").fill(title)
  await form.getByRole("button", { name: "Create Task" }).click()
  await page.getByRole("link", { name: "Continue" }).click()
  await page.goto("/quests?view=all&arrange=1")
  const article = page.getByRole("article", { name: title })
  await expect(
    page.locator('[data-quest-order-id][tabindex="0"]', { has: article }),
  ).toBeVisible()
}

async function visibleQuestOrder(page: Page) {
  return page
    .getByRole("article")
    .evaluateAll((articles) =>
      articles.map(
        (article) =>
          article.querySelector('[data-slot="card-title"]')?.textContent ?? "",
      ),
    )
}

test("creates and clears a Quest with keyboard-only Quest controls", async ({
  page,
}) => {
  const title = `Keyboard Quest ${randomUUID().slice(0, 8)}`
  await register(page, "keyboard")

  await page.getByRole("button", { name: "New task", exact: true }).focus()
  await page.keyboard.press("Enter")
  const composer = page.getByRole("dialog", { name: "New task" })
  const titleField = composer.getByLabel("Task title")
  await expect(titleField).toBeFocused()
  await titleField.pressSequentially(title)

  await page.keyboard.press("Control+Enter")
  await expect(composer).toHaveCount(0)
  await page.goto("/quests?view=all")
  await page.getByRole("searchbox", { name: "Search" }).fill(title)

  const quest = page.getByRole("article", { name: title })
  await expect(quest).toBeVisible()
  const listItem = page.locator('[data-quest-order-id][tabindex="0"]', {
    has: quest,
  })
  await listItem.focus()
  await expect(listItem).toBeFocused()
  await page.keyboard.press("c")
  await expect(
    page.getByRole("dialog").filter({ hasText: title }),
  ).toBeVisible()

  await page.goto("/cleared")
  await expect(page.getByRole("article", { name: title })).toBeVisible()
})

test("persists drag-and-drop and keyboard Quest ordering", async ({ page }) => {
  const suffix = randomUUID().slice(0, 8)
  const first = `First ordered Quest ${suffix}`
  const second = `Second ordered Quest ${suffix}`
  const third = `Third ordered Quest ${suffix}`
  await register(page, "ordering")
  await page.goto("/quests")
  await createQuest(page, first)
  await createQuest(page, second)
  await createQuest(page, third)

  const thirdHandle = page.getByRole("button", {
    name: `Drag ${third} to reorder`,
  })
  const firstDropTarget = page.locator("[data-quest-order-id]", {
    has: page.getByRole("article", { name: first }),
  })
  await thirdHandle.dragTo(firstDropTarget)
  await expect(
    page.getByRole("status").filter({
      hasText: `${third} moved and its order was saved.`,
    }),
  ).toContainText("moved and its order was saved")
  await page.reload()
  await expect
    .poll(() => visibleQuestOrder(page))
    .toEqual([third, first, second])

  const keyboardHandle = page.getByRole("button", {
    name: `Drag ${third} to reorder`,
  })
  await keyboardHandle.focus()
  await page.keyboard.press("Alt+ArrowDown")
  await expect(
    page.getByRole("status").filter({
      hasText: `${third} moved and its order was saved.`,
    }),
  ).toContainText("moved and its order was saved")
  await page.reload()
  await expect
    .poll(() => visibleQuestOrder(page))
    .toEqual([first, third, second])
})

test("rolls an optimistic reorder back when versions conflict", async ({
  context,
  page,
}) => {
  const suffix = randomUUID().slice(0, 8)
  const first = `Conflict first ${suffix}`
  const updatedFirst = `${first} updated`
  const second = `Conflict second ${suffix}`
  await register(page, "rollback")
  await page.goto("/quests")
  await createQuest(page, first)
  await createQuest(page, second)

  const stalePage = await context.newPage()
  await stalePage.goto("/quests?view=all&arrange=1")

  const firstQuest = page.getByRole("article", { name: first })
  await firstQuest.getByText("Edit Task", { exact: true }).click()
  const editForm = firstQuest.locator("details[open] form").first()
  await editForm.getByLabel("Task title").fill(updatedFirst)
  await editForm.getByRole("button", { name: "Save changes" }).click()
  await expect(
    page.getByText("Task details updated", { exact: true }),
  ).toBeVisible()

  await stalePage.route(/\/quests(?:\?.*)?$/u, async (route) => {
    if (route.request().method() === "POST") {
      await new Promise((resolve) => setTimeout(resolve, 450))
    }
    await route.continue()
  })
  await stalePage.getByRole("button", { name: `Move ${second} up` }).click()
  await expect.poll(() => visibleQuestOrder(stalePage)).toEqual([second, first])
  await expect(
    stalePage.getByText(
      "A task was updated elsewhere. The previous order was restored.",
      { exact: true },
    ),
  ).toBeVisible()
  await expect
    .poll(() => visibleQuestOrder(stalePage))
    .toEqual([updatedFirst, second])
  await stalePage.close()
})
