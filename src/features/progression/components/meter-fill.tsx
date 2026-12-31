/** Render the actual value on the server and during hydration. CSS controls
 * the entrance and subsequent updates, including reduced motion. */
export function MeterFill({ percent }: Readonly<{ percent: number }>) {
  return (
    <span
      className="meter-fill"
      style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
    />
  )
}
