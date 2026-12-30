import { randomUUID } from "node:crypto"

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import {
  parseRescheduleQuest,
  parseRestoreQuest,
  createQuestSchema,
  editQuestSchema,
  editQuestScheduleSchema,
  parseCreateQuestForm,
  parseEditQuestForm,
  parseEditQuestSchedule,
  parseRestoreQuestSchedule,
  questReorderSchema,
  questTransitionSchema,
} from "@/features/quests/validation/quest-validation"

const validQuest = {
  description: "Prepare a bounded implementation.",
  dueAt: "2026-08-08T13:30",
  priority: "high",
  startAt: "2026-08-08T09:00",
  title: "Ship the Quest loop",
}

describe("Quest validation", () => {
  it("normalizes a valid create command into UTC dates", () => {
    const result = createQuestSchema.parse(validQuest)

    expect(result).toMatchObject({
      description: validQuest.description,
      priority: "high",
      title: validQuest.title,
    })
    expect(result.startAt?.toISOString()).toBe("2026-08-08T09:00:00.000Z")
    expect(result.dueAt?.toISOString()).toBe("2026-08-08T13:30:00.000Z")
  })

  it("rejects blank and oversized titles", () => {
    expect(
      createQuestSchema.safeParse({ ...validQuest, title: "   " }).success,
    ).toBe(false)
    expect(
      createQuestSchema.safeParse({ ...validQuest, title: "x".repeat(161) })
        .success,
    ).toBe(false)
  })

  it("rejects invalid priorities, calendar dates, and reversed schedules", () => {
    expect(
      createQuestSchema.safeParse({ ...validQuest, priority: "legendary" })
        .success,
    ).toBe(false)
    expect(
      createQuestSchema.safeParse({
        ...validQuest,
        dueAt: "2026-02-31T13:30",
      }).success,
    ).toBe(false)

    const reversed = createQuestSchema.safeParse({
      ...validQuest,
      dueAt: "2026-08-08T08:59",
    })
    expect(reversed.success).toBe(false)
    expect(
      reversed.success ? [] : reversed.error.flatten().fieldErrors.dueAt,
    ).toContain("Due time must be after start time.")
  })

  it("accepts empty optional fields and rejects unknown input", () => {
    expect(
      createQuestSchema.parse({
        description: null,
        dueAt: "",
        priority: "medium",
        startAt: "",
        title: "Unscheduled Quest",
      }),
    ).toMatchObject({ description: "", dueAt: null, startAt: null })

    expect(
      createQuestSchema.safeParse({ ...validQuest, workspaceId: randomUUID() })
        .success,
    ).toBe(false)
  })

  it("requires a name when custom task type is selected", () => {
    const unnamed = createQuestSchema.safeParse({
      ...validQuest,
      customType: "",
      taskType: "custom",
    })
    expect(unnamed.success).toBe(false)
    expect(
      unnamed.success ? [] : unnamed.error.flatten().fieldErrors.customType,
    ).toContain("Name your custom task type.")

    expect(
      createQuestSchema.safeParse({
        ...validQuest,
        customType: "Fitness",
        taskType: "custom",
      }).success,
    ).toBe(true)
  })

  it("requires valid identifiers and positive optimistic versions", () => {
    const questId = randomUUID()
    expect(
      questTransitionSchema.safeParse({ expectedVersion: 1, questId }).success,
    ).toBe(true)
    expect(
      questTransitionSchema.safeParse({ expectedVersion: 0, questId }).success,
    ).toBe(false)
    expect(
      editQuestSchema.safeParse({
        ...validQuest,
        expectedVersion: 1,
        questId: "not-a-uuid",
      }).success,
    ).toBe(false)
  })

  it("bounds Quest ordering and rejects duplicate identifiers", () => {
    const questId = randomUUID()
    expect(
      questReorderSchema.safeParse({
        quests: [
          { expectedVersion: 1, questId },
          { expectedVersion: 1, questId },
        ],
      }).success,
    ).toBe(false)
    expect(
      questReorderSchema.safeParse({
        quests: [
          { expectedVersion: 1, questId },
          { expectedVersion: 1, questId: randomUUID() },
        ],
      }).success,
    ).toBe(true)
  })
})

describe("schedule-only edits", () => {
  // Fixtures use fixed 2026 dates as "future" values; pin the clock so the
  // elapsed-schedule rule does not depend on when the suite runs.
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] })
    vi.setSystemTime(new Date("2026-08-15T00:00:00.000Z"))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  const base = { expectedVersion: 2, questId: randomUUID() }

  it("parses only supplied local minutes in the saved timezone", () => {
    const result = parseEditQuestSchedule(
      { ...base, dueAt: "2026-11-01T09:30" },
      "Asia/Kolkata",
    )
    expect(result.success).toBe(true)
    if (!result.success) return
    expect(result.data).toEqual({
      ...base,
      dueAt: new Date("2026-11-01T04:00:00.000Z"),
    })
    expect(result.data).not.toHaveProperty("startAt")
  })

  it("preserves null clears and requires at least one supplied schedule value", () => {
    expect(parseEditQuestSchedule({ ...base, startAt: null }, "UTC")).toEqual({
      success: true,
      data: { ...base, startAt: null },
    })
    for (const input of [base, { ...base, startAt: undefined }]) {
      expect(parseEditQuestSchedule(input, "UTC").success).toBe(false)
      expect(editQuestScheduleSchema.safeParse(input).success).toBe(false)
    }
  })

  it.each([
    ["2026-02-30T09:00", "UTC"],
    ["2026-08-08T24:00", "UTC"],
    ["2026-08-08T09:00", "Invalid/Timezone"],
    ["2026-03-08T02:30", "America/New_York"],
    ["2026-08-08T09:00:12Z", "UTC"],
    ["", "UTC"],
    [new Date("2026-08-08T09:00Z"), "UTC"],
  ])("rejects invalid local input %s in %s", (startAt, timezone) => {
    expect(parseEditQuestSchedule({ ...base, startAt }, timezone).success).toBe(
      false,
    )
  })

  it("uses the existing deterministic offset for a changed fall-back minute", () => {
    const result = parseEditQuestSchedule(
      { ...base, startAt: "2026-11-01T01:30" },
      "America/New_York",
    )
    expect(result).toEqual({
      success: true,
      data: { ...base, startAt: new Date("2026-11-01T05:30:00.000Z") },
    })
  })

  it("rejects reversed schedules and equal start and due instants", () => {
    const input = { ...base, startAt: "2026-11-01T09:30" }
    const reversed = parseEditQuestSchedule(
      { ...input, dueAt: "2026-11-01T09:29" },
      "Asia/Kolkata",
    )
    expect(reversed.success).toBe(false)
    if (!reversed.success) {
      expect(reversed.error.flatten().fieldErrors.dueAt).toContain(
        "Due time must be after start time.",
      )
    }
    const equal = parseEditQuestSchedule(
      { ...input, dueAt: input.startAt },
      "Asia/Kolkata",
    )
    expect(equal.success).toBe(false)
    if (!equal.success) {
      expect(equal.error.flatten().fieldErrors.dueAt).toContain(
        "Due time must be after start time.",
      )
    }
  })

  it("rejects elapsed schedule edits to match task creation rules", () => {
    const now = new Date("2026-11-01T10:00:00.000Z")
    const elapsedStart = parseEditQuestSchedule(
      { ...base, startAt: "2026-11-01T09:30" },
      "UTC",
      { now },
    )
    expect(elapsedStart.success).toBe(false)
    if (!elapsedStart.success) {
      expect(elapsedStart.error.flatten().fieldErrors.startAt).toContain(
        "That start time has already passed. Pick a later time.",
      )
    }

    const elapsedDue = parseEditQuestSchedule(
      { ...base, dueAt: "2026-11-01T09:30" },
      "UTC",
      { now },
    )
    expect(elapsedDue.success).toBe(false)
    if (!elapsedDue.success) {
      expect(elapsedDue.error.flatten().fieldErrors.dueAt).toContain(
        "That due time has already passed. Pick a later time.",
      )
    }

    const future = parseEditQuestSchedule(
      { ...base, dueAt: "2026-11-01T11:00" },
      "UTC",
      { now },
    )
    expect(future.success).toBe(true)
  })

  it.each([
    { title: "Unrelated edit" },
    { recurrenceRule: "FREQ=DAILY" },
    { expectedVersion: 0 },
    { questId: "invalid" },
  ])("rejects unrelated fields or invalid identity: %o", (extra) => {
    expect(
      parseEditQuestSchedule({ ...base, dueAt: null, ...extra }, "UTC").success,
    ).toBe(false)
  })
})

describe("new task schedules must stay in the future", () => {
  const timezone = "Asia/Kolkata"
  const now = new Date("2026-08-11T12:00:00.000Z")
  const base = {
    description: "",
    priority: "medium",
    title: "Push ups",
  }

  it("rejects a due time that has already passed", () => {
    const result = parseCreateQuestForm(
      { ...base, dueAt: "2026-08-11T16:00", startAt: "" },
      timezone,
      { now },
    )

    expect(result.success).toBe(false)
    expect(
      result.success ? null : result.error.flatten().fieldErrors.dueAt?.[0],
    ).toMatch(/already passed/u)
  })

  it("rejects a start time that has already passed", () => {
    const result = parseCreateQuestForm(
      { ...base, dueAt: "", startAt: "2026-08-11T09:00" },
      timezone,
      { now },
    )

    expect(result.success).toBe(false)
    expect(
      result.success ? null : result.error.flatten().fieldErrors.startAt?.[0],
    ).toMatch(/already passed/u)
  })

  it("accepts a window still ahead in the workspace zone", () => {
    // 18:30 IST is 13:00Z, one hour after the injected present.
    const result = parseCreateQuestForm(
      { ...base, dueAt: "2026-08-11T19:00", startAt: "2026-08-11T18:30" },
      timezone,
      { now },
    )

    expect(result.success).toBe(true)
  })

  it("keeps tasks without a schedule valid", () => {
    expect(
      parseCreateQuestForm({ ...base, dueAt: "", startAt: "" }, timezone, {
        now,
      }).success,
    ).toBe(true)
  })

  it("lets queued offline work sync after its window closed", () => {
    const result = parseCreateQuestForm(
      { ...base, dueAt: "2026-08-11T16:00", startAt: "" },
      timezone,
      { allowElapsedSchedule: true, now },
    )

    expect(result.success).toBe(true)
  })

  it("leaves edits of an already overdue task alone", () => {
    const result = parseEditQuestForm(
      {
        ...base,
        dueAt: "2026-08-11T16:00",
        expectedVersion: 2,
        questId: "00000000-0000-4000-8000-000000000001",
        startAt: "",
      },
      timezone,
    )

    expect(result.success).toBe(true)
  })

  it("requires a fresh future timeline before restoring", () => {
    const questId = "00000000-0000-4000-8000-000000000001"
    const valid = parseRestoreQuestSchedule(
      {
        dueAt: "2026-08-11T19:30",
        expectedVersion: 3,
        questId,
        startAt: "2026-08-11T18:30",
      },
      timezone,
      now,
    )
    const elapsed = parseRestoreQuestSchedule(
      {
        dueAt: "2026-08-11T17:15",
        expectedVersion: 3,
        questId,
        startAt: "2026-08-11T17:00",
      },
      timezone,
      now,
    )
    const reversed = parseRestoreQuestSchedule(
      {
        dueAt: "2026-08-11T18:30",
        expectedVersion: 3,
        questId,
        startAt: "2026-08-11T19:30",
      },
      timezone,
      now,
    )
    const nextDay = parseRestoreQuestSchedule(
      {
        dueAt: "2026-08-12T10:00",
        expectedVersion: 3,
        questId,
        startAt: "2026-08-12T09:00",
      },
      timezone,
      now,
      { sameDayOnly: true },
    )
    const nextDayForOrdinaryReschedule = parseRestoreQuestSchedule(
      {
        dueAt: "2026-08-12T10:00",
        expectedVersion: 3,
        questId,
        startAt: "2026-08-12T09:00",
      },
      timezone,
      now,
    )

    expect(valid.success).toBe(true)
    expect(elapsed.success).toBe(false)
    expect(reversed.success).toBe(false)
    expect(nextDay.success).toBe(false)
    expect(nextDayForOrdinaryReschedule.success).toBe(true)
  })
})

describe("rescheduling a missed task", () => {
  const questId = randomUUID()
  const now = new Date("2026-12-06T23:40:00.000Z")

  it("accepts Anytime: both times left empty", () => {
    const parsed = parseRescheduleQuest(
      { dueAt: "", expectedVersion: 2, questId, startAt: "" },
      "UTC",
      now,
    )
    expect(parsed).toEqual({
      data: { dueAt: null, expectedVersion: 2, questId, startAt: null },
      success: true,
    })
  })

  it("accepts a future window", () => {
    const parsed = parseRescheduleQuest(
      {
        dueAt: "2026-12-07T23:15",
        expectedVersion: 2,
        questId,
        startAt: "2026-12-07T22:15",
      },
      "UTC",
      now,
    )
    expect(parsed.success).toBe(true)
  })

  it("refuses one time without the other, or a time already past", () => {
    expect(
      parseRescheduleQuest(
        { dueAt: "", expectedVersion: 2, questId, startAt: "2026-12-07T22:15" },
        "UTC",
        now,
      ).success,
    ).toBe(false)
    expect(
      parseRescheduleQuest(
        {
          dueAt: "2026-12-06T23:30",
          expectedVersion: 2,
          questId,
          startAt: "2026-12-06T22:30",
        },
        "UTC",
        now,
      ).success,
    ).toBe(false)
  })
})

describe("restoring from Trash", () => {
  const questId = randomUUID()

  it("restores Anytime today as due at the last minute of the day", () => {
    const parsed = parseRestoreQuest(
      { dueAt: "", expectedVersion: 3, questId, startAt: "" },
      "Asia/Kolkata",
      new Date("2026-12-06T18:16:00.000Z"),
    )
    expect(parsed).toEqual({
      data: {
        // 23:59 IST
        dueAt: new Date("2026-12-06T18:29:00.000Z"),
        expectedVersion: 3,
        questId,
        startAt: null,
      },
      success: true,
    })
  })

  it("refuses Anytime once the day has run out", () => {
    expect(
      parseRestoreQuest(
        { dueAt: "", expectedVersion: 3, questId, startAt: "" },
        "UTC",
        new Date("2026-12-06T23:59:30.000Z"),
      ).success,
    ).toBe(false)
  })
})
