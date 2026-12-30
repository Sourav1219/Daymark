/** Greeting for the hour in the workspace's time zone. After midnight it
 * gently notices the hour ("Still up, Sourav?"). */
export function greetingFor(
  referenceNow: string,
  timezone: string,
): Readonly<{ ask?: boolean; part: string; text: string }> {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hourCycle: "h23",
      timeZone: timezone,
    }).format(new Date(referenceNow)),
  )
  if (hour >= 5 && hour < 12) return { part: "morning", text: "Good morning" }
  if (hour >= 12 && hour < 17)
    return { part: "afternoon", text: "Good afternoon" }
  if (hour >= 17) return { part: "evening", text: "Good evening" }
  return { ask: true, part: "night", text: "Still up" }
}
