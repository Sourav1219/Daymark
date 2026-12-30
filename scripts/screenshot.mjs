// Development helper: open a page of the running dev server in a phone-sized
// browser and save a screenshot, so layouts can be checked at exact sizes.
//
//   pnpm shot login                       sign in once (opens a real browser)
//   pnpm shot /today                      screenshot at 393x852
//   pnpm shot /sign-in --width 360 --height 800
//   pnpm shot /today --inspect            with the layout inspector switched on
//   pnpm shot /today --hover ".today-card" --inspect   measure one element
//   pnpm shot /today --out today-small    name the file (.shots/today-small.png)
//   pnpm shot /today --measure ".today-card"   print positions as JSON
//
// Screenshots go to .shots/ and the saved login to .shot-auth.json; both are
// git-ignored. Needs the dev server (pnpm dev) to be running.
import { mkdir } from "node:fs/promises"
import { existsSync } from "node:fs"

import { chromium } from "@playwright/test"

const baseUrl = process.env.SHOT_BASE_URL ?? "http://localhost:3000"
const authFile = ".shot-auth.json"
const args = process.argv.slice(2)

function option(name, fallback) {
  const index = args.indexOf(`--${name}`)
  return index === -1 ? fallback : (args[index + 1] ?? fallback)
}

const flag = (name) => args.includes(`--${name}`)

async function login() {
  const browser = await chromium.launch({ headless: false })
  const context = await browser.newContext({
    viewport: { height: 852, width: 393 },
  })
  const page = await context.newPage()
  await page.goto(`${baseUrl}/sign-in`)
  console.log("Sign in in the browser window. Waiting up to 5 minutes...")
  await page.waitForURL(/\/(today|quests|gates|progress|profile)/, {
    timeout: 5 * 60_000,
  })
  await context.storageState({ path: authFile })
  await browser.close()
  console.log(`Saved login to ${authFile}. Screenshots can now open app pages.`)
}

async function shoot() {
  const route = args.find((value) => value.startsWith("/")) ?? "/today"
  const width = Number(option("width", "393"))
  const height = Number(option("height", "852"))
  const scale = Number(option("scale", "2"))
  const name =
    option("out", "") ||
    `${route.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "home"}-${width}x${height}`

  const browser = await chromium.launch()
  const context = await browser.newContext({
    deviceScaleFactor: scale,
    hasTouch: true,
    isMobile: true,
    ...(existsSync(authFile) ? { storageState: authFile } : {}),
    viewport: { height, width },
  })
  const page = await context.newPage()
  await page.goto(`${baseUrl}${route}`, { waitUntil: "networkidle" })

  if (new URL(page.url()).pathname !== route.split("?")[0]) {
    console.log(`Redirected to ${page.url()}`)
    if (page.url().includes("/sign-in") && !existsSync(authFile)) {
      console.log("This page needs a login. Run: pnpm shot login")
    }
  }

  const measureSelector = option("measure", "")
  if (measureSelector) {
    const boxes = await page.$$eval(measureSelector, (nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect()
        return {
          class: String(node.className).slice(0, 80),
          height: Math.round(rect.height * 10) / 10,
          left: Math.round(rect.left * 10) / 10,
          tag: node.tagName.toLowerCase(),
          top: Math.round(rect.top * 10) / 10,
          width: Math.round(rect.width * 10) / 10,
        }
      }),
    )
    console.log(JSON.stringify(boxes, null, 2))
  }

  if (flag("inspect")) {
    await page.keyboard.press("d")
    const hover = option("hover", "")
    if (hover) await page.locator(hover).first().hover()
    await page.waitForTimeout(300)
  }

  await mkdir(".shots", { recursive: true })
  const file = `.shots/${name}.png`
  await page.screenshot({ fullPage: flag("full"), path: file })
  console.log(`Saved ${file} (${width}x${height} @${scale}x)`)
  await browser.close()
}

try {
  await (args[0] === "login" ? login() : shoot())
} catch (error) {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
}
