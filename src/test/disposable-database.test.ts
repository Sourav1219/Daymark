import { expect, it, vi } from "vitest"
import { assertDisposableDatabase } from "../../scripts/disposable-database"

it("rejects accidental cleanup of an unconfirmed database", () => {
  vi.stubEnv("TRAKETO_DISPOSABLE_DATABASE", undefined)
  try {
    expect(() =>
      assertDisposableDatabase("postgresql://localhost/app_test"),
    ).not.toThrow()
    for (const value of [
      "postgresql://localhost/app",
      "postgresql://db.example.test/app_test",
      "postgresql://localhost/app_test?host=remote",
      "postgresql://localhost/app_test?dbname=app",
    ])
      expect(() => assertDisposableDatabase(value)).toThrow()
    vi.stubEnv("TRAKETO_DISPOSABLE_DATABASE", "scratch")
    expect(() =>
      assertDisposableDatabase("postgresql://db.example.test/scratch"),
    ).not.toThrow()
  } finally {
    vi.unstubAllEnvs()
  }
})
