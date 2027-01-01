import { defineConfig } from "@playwright/test"

import base from "./playwright.config"

/**
 * Screenshot comparison for the public screens, at the phone sizes that matter.
 *
 *   pnpm test:visual           compare against the saved screenshots
 *   pnpm test:visual:update    accept the current look as the new baseline
 *
 * Baselines live in e2e/visual/screens.spec.ts-snapshots/ and are specific to
 * the operating system that made them, so this is a local check, not a CI gate.
 */
const port = process.env.PLAYWRIGHT_VISUAL_PORT ?? "3101"
const baseURL = `http://127.0.0.1:${port}`
const webServer = Array.isArray(base.webServer)
  ? base.webServer[0]
  : base.webServer

export default defineConfig({
  ...base,
  testDir: "./e2e/visual",
  testIgnore: [],
  fullyParallel: false,
  expect: {
    timeout: 15_000,
    toHaveScreenshot: { animations: "disabled", maxDiffPixelRatio: 0.01 },
  },
  use: { ...base.use, baseURL },
  projects: [
    {
      name: "phone-393",
      use: { viewport: { height: 852, width: 393 } },
    },
    {
      name: "phone-360",
      use: { viewport: { height: 800, width: 360 } },
    },
    {
      name: "desktop-frame",
      use: { viewport: { height: 900, width: 1280 } },
    },
  ],
  webServer: {
    ...webServer,
    // Keep the sign-up layout independent of credentials on the developer's machine.
    env: {
      ...webServer?.env,
      BETTER_AUTH_URL: baseURL,
      GOOGLE_CLIENT_ID: "",
      GOOGLE_CLIENT_SECRET: "",
    },
    command: `pnpm dev --hostname 127.0.0.1 --port ${port}`,
    url: `${baseURL}/api/health`,
  },
})
