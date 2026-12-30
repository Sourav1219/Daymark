import { expect, it, vi } from "vitest"
import { logger } from "./logger"

it("reports the incident without query parameters or raw provider errors", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {})
  try {
    logger.error(
      "Save failed",
      new Error("Failed query: insert... params: private-task"),
      { incident_id: "ref" },
    )
    expect(log).toHaveBeenCalledWith(expect.stringContaining("ref"))
    expect(log.mock.calls.flat().join()).not.toContain("private-task")
  } finally {
    log.mockRestore()
  }
})
