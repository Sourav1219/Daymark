"use client"

import { useState, type ReactNode } from "react"

/**
 * Recent wins with the first few showing and the rest behind one button, so
 * a busy week doesn't make a very long page. The server marks the hidden
 * rows (data-extra); this only lets them show.
 */
export function ProgressShowMore({
  children,
  hiddenCount,
}: Readonly<{ children: ReactNode; hiddenCount: number }>) {
  const [expanded, setExpanded] = useState(false)

  return (
    <div className="pg-wins__days" data-expanded={expanded}>
      {children}
      {hiddenCount > 0 && !expanded ? (
        <button
          className="pg-wins__more"
          onClick={() => setExpanded(true)}
          type="button"
        >
          Show {hiddenCount} more
        </button>
      ) : null}
    </div>
  )
}
