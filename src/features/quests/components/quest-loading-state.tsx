import { ChevronLeft } from "lucide-react"
import "@/app/styles/quest-studio.css"
import { SkeletonLine } from "@/components/system/skeleton-line"

/**
 * Trash while it loads: its header, the "Deleted today" group and two rows,
 * each in the page's own classes so the list fills in where it will sit.
 */
export function TrashLoadingState() {
  return (
    <div
      aria-label="Loading Trash"
      className="quest-studio-page exact-route-loading"
      role="status"
    >
      <span className="sr-only">Loading Trash</span>
      <div className="quest-studio trash-page">
        <header className="quest-overview" data-view="trash">
          <span aria-hidden="true" className="quest-overview__back">
            <ChevronLeft />
          </span>
          <div className="quest-overview__copy">
            <h1>Trash</h1>
            <p className="quest-overview__sub">
              <SkeletonLine width="3.5rem" />
            </p>
          </div>
        </header>
        <section aria-hidden="true" className="quest-studio__panel">
          <div className="trash-groups">
            <section className="trash-group">
              <div className="trash-group__header">
                <h2 className="trash-group__title">
                  <SkeletonLine width="6rem" />
                </h2>
                <p className="trash-group__note">
                  <SkeletonLine width="8rem" />
                </p>
              </div>
              <div className="trash-group__list">
                {["68%", "44%"].map((width) => (
                  <article className="trash-row" key={width}>
                    <div className="trash-row__main">
                      <h3 className="trash-row__title">
                        <SkeletonLine width={width} />
                      </h3>
                      <p className="trash-row__meta">
                        <SkeletonLine width="9rem" />
                      </p>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          </div>
        </section>
      </div>
    </div>
  )
}
