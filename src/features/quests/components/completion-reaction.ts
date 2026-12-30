const weights = [
  ["jump", 18],
  ["clap", 26],
  ["wink", 32],
  ["star", 11],
  ["hug", 13],
] as const

export type CompletionReaction = (typeof weights)[number][0]

// Pick from the remaining weights directly so a repeat never needs a retry.
export function nextCompletionReaction(
  previous: CompletionReaction | null,
  random = Math.random(),
): CompletionReaction {
  const choices = weights.filter(([name]) => name !== previous)
  let roll = random * choices.reduce((sum, [, weight]) => sum + weight, 0)
  for (const [name, weight] of choices) {
    roll -= weight
    if (roll < 0) return name
  }
  return choices[0]![0]
}
