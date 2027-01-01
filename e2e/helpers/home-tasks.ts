import { expect, type Page } from "@playwright/test"

export async function startTask(page: Page, title: string) {
  await page.getByRole("button", { name: "New task", exact: true }).click()
  const sheet = page.getByRole("dialog", { name: "New task" })
  await sheet.getByLabel("Task title").fill(title)
  return sheet
}

export async function addTask(page: Page, title: string) {
  const sheet = await startTask(page, title)
  await sheet.getByRole("button", { name: "Create Task", exact: true }).click()
  await expect(sheet).toHaveCount(0)
  const task = page.getByRole("article", { name: title, exact: true })
  await expect(task).toBeVisible()
  return task
}

export async function deleteTask(page: Page, title: string) {
  const task = page.getByRole("article", { name: title, exact: true })
  await expect(page.locator(".today-sheet, [data-delivery]")).toHaveCount(0)
  const handle = task.getByRole("button", {
    name: `Edit task ${title}`,
    exact: true,
  })
  await handle.hover({ timeout: 5000 })
  const bounds = await handle.boundingBox()
  if (!bounds) throw new Error("Task is not visible")
  const x = bounds.x + bounds.width / 2,
    y = bounds.y + bounds.height / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x - 72, y, { steps: 8 })
  await page.mouse.up()
  await page
    .getByRole("button", { name: `Delete active task ${title}`, exact: true })
    .click({ timeout: 5000 })
  await expect(task).toHaveCount(0)
}

export async function openOfflineStorage(page: Page) {
  await page.goto("/profile/data", { waitUntil: "networkidle" })
  await page.getByRole("button", { name: /^Offline storage/ }).click()
}
