import { describe, expect, it } from "vitest"

import { listTimezoneOptions } from "@/features/reminders/domain/timezone"

describe("listTimezoneOptions", () => {
  const at = new Date("2026-01-15T12:00:00.000Z")

  it("labels zones with their current UTC offset", () => {
    const options = listTimezoneOptions("UTC", at)

    expect(options).toContainEqual({
      label: "Asia/Kolkata (GMT+05:30)",
      value: "Asia/Kolkata",
    })
    expect(options).toContainEqual({
      label: "America/New York (GMT-05:00)",
      value: "America/New_York",
    })
    expect(options).toContainEqual({ label: "UTC (GMT+00:00)", value: "UTC" })
  })

  it("always offers the saved zone, sorted and without duplicates", () => {
    const options = listTimezoneOptions("Etc/GMT+3", at)
    const values = options.map(({ value }) => value)

    expect(values).toContain("Etc/GMT+3")
    expect(new Set(values).size).toBe(values.length)
    expect(values).toEqual([...values].sort((a, b) => a.localeCompare(b)))
  })

  it("ignores an invalid saved zone", () => {
    expect(
      listTimezoneOptions("Not/AZone", at).map(({ value }) => value),
    ).not.toContain("Not/AZone")
  })
})
