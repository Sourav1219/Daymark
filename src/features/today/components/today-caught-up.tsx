import { Check } from "lucide-react"

/**
 * A calm note in place of the Upcoming list once nothing is left open. It
 * says what is true now: missed tasks that need a new time come first,
 * otherwise that everything planned is done.
 */
export function TodayCaughtUp({
  doneCount,
  historical,
  missedCount,
}: Readonly<{
  doneCount: number
  historical: boolean
  missedCount: number
}>) {
  const missed =
    missedCount === 1 ? "1 missed task" : `${missedCount} missed tasks`
  const line = missedCount
    ? historical
      ? missedCount === 1
        ? "1 task was missed."
        : `${missedCount} tasks were missed.`
      : `${missed} ${missedCount === 1 ? "needs" : "need"} a new time.`
    : doneCount
      ? historical
        ? "Everything planned was done."
        : "Everything planned for today is done."
      : null

  return (
    <div className="today-caught-up" role="status">
      <span aria-hidden="true" className="today-caught-up__icon">
        <Check />
      </span>
      <p className="today-caught-up__title">
        {historical ? "Nothing left open" : "All caught up"}
      </p>
      {line ? <p className="today-caught-up__text">{line}</p> : null}
    </div>
  )
}
