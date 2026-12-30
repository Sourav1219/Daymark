import { describe, expect, it } from "vitest"

import { hourAs, parseTypedTime, twelveHour } from "./typed-time"

describe("parseTypedTime", () => {
  it("reads the usual ways people type a time", () => {
    expect(parseTypedTime("426")).toMatchObject({
      hours: 4,
      meridiem: null,
      minutes: 26,
      twentyFourHour: false,
    })
    expect(parseTypedTime("4:26")).toMatchObject({ hours: 4, minutes: 26 })
    expect(parseTypedTime("4.26p")).toMatchObject({
      hours: 4,
      meridiem: "pm",
      minutes: 26,
    })
    expect(parseTypedTime("4 pm")).toMatchObject({
      hours: 4,
      meridiem: "pm",
      minutes: 0,
    })
    expect(parseTypedTime("16:26")).toMatchObject({
      hours: 16,
      minutes: 26,
      twentyFourHour: true,
    })
    expect(parseTypedTime("1630")).toMatchObject({ hours: 16, minutes: 30 })
    expect(parseTypedTime("04:26")).toMatchObject({ twentyFourHour: true })
  })

  it("rejects what is not a time", () => {
    expect(parseTypedTime("")).toBeNull()
    expect(parseTypedTime("4:7")).toBeNull()
    expect(parseTypedTime("25:00")).toBeNull()
    expect(parseTypedTime("4:60")).toBeNull()
    expect(parseTypedTime("13pm")).toBeNull()
    expect(parseTypedTime("soon")).toBeNull()
  })
})

describe("twelve-hour helpers", () => {
  it("converts both ways", () => {
    expect(twelveHour("16:05")).toEqual({ pm: true, text: "4:05" })
    expect(twelveHour("00:30")).toEqual({ pm: false, text: "12:30" })
    expect(twelveHour("12:00")).toEqual({ pm: true, text: "12:00" })
    const twelve = parseTypedTime("12:15")!
    expect(hourAs(twelve, false)).toBe(0)
    expect(hourAs(twelve, true)).toBe(12)
  })
})
