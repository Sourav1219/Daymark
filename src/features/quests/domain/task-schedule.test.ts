import { expect, it } from "vitest"

import { adjustTaskSchedule } from "./task-schedule"

it.each([
  ["", "2026-08-01T09:00", "2026-08-01T09:00"],
  ["2026-08-01T09:00", "", ""],
  ["2026-08-01T09:00", "2026-08-01T09:15", "2026-08-01T09:15"],
  ["2026-08-01T09:00", "2026-08-01T09:00", "2026-08-01T10:00"],
  ["2026-08-01T23:30", "2026-08-01T09:00", "2026-08-02T00:30"],
])("adjusts a local task window from %s to %s", (startAt, dueAt, expected) => {
  expect(adjustTaskSchedule({ startAt, dueAt }, "Asia/Kolkata")).toEqual({
    startAt,
    dueAt: expected,
  })
})

it("advances by one elapsed hour across the spring clock change", () => {
  const startAt = "2026-03-08T01:30"
  expect(
    adjustTaskSchedule({ startAt, dueAt: startAt }, "America/New_York").dueAt,
  ).toBe("2026-03-08T03:30")
})
