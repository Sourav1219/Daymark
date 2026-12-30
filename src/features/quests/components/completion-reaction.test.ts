import { describe, expect, it } from "vitest"

import { nextCompletionReaction } from "./completion-reaction"

describe("ordinary task reactions", () => {
  const names = ["jump", "clap", "wink", "star", "hug"] as const
  const rolls = Array.from({ length: 100 }, (_, index) => (index + 0.5) / 100)

  it("keeps star bounce and heart hug rarer than the everyday gestures", () => {
    const reactions = rolls.map((roll) => nextCompletionReaction(null, roll))
    const frequency = (name: string) =>
      reactions.filter((item) => item === name).length
    expect(Math.max(frequency("star"), frequency("hug"))).toBeLessThan(
      Math.min(frequency("jump"), frequency("clap"), frequency("wink")),
    )
  })

  it.each(names)(
    "excludes %s for one turn and keeps every other gesture available",
    (previous) => {
      const choices = rolls.map((roll) =>
        nextCompletionReaction(previous, roll),
      )
      expect(new Set(choices)).toEqual(
        new Set(names.filter((name) => name !== previous)),
      )
    },
  )
})
