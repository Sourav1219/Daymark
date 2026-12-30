import { resolve } from "node:path"

import { defineConfig } from "vitest/config"
import { assertDisposableDatabase } from "./scripts/disposable-database.ts"

if (process.env.TEST_DATABASE_URL)
  assertDisposableDatabase(process.env.TEST_DATABASE_URL)

export default defineConfig({
  resolve: {
    alias: {
      "@": resolve(process.cwd(), "src"),
      "@sentry/nextjs/config": resolve(
        process.cwd(),
        "src/test/sentry-nextjs.ts",
      ),
      "@sentry/nextjs": resolve(process.cwd(), "src/test/sentry-nextjs.ts"),
      "server-only": resolve(process.cwd(), "src/test/server-only.ts"),
    },
  },
  test: {
    environment: "jsdom",
    exclude: [
      "e2e/**",
      "pwa-e2e/**",
      "node_modules/**",
      ".next/**",
      ".kilo/**",
    ],
    fileParallelism: false,
    // Minimal server env so modules that read the validated server
    // configuration (e.g. the canonical CSRF origin) behave deterministically
    // under test without depending on developer machine state.
    env: {
      BETTER_AUTH_SECRET: "vitest-secret-that-is-at-least-32-characters",
      BETTER_AUTH_URL: "https://vitest.example.test",
      DATABASE_URL: "postgresql://vitest:vitest@example.test/vitest",
    },
    setupFiles: ["./src/test/setup.ts"],
    coverage: {
      reporter: ["text", "html"],
    },
  },
})
