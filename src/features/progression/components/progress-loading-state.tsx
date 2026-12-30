import "@/app/styles/progress-redesign.css"

import { SkeletonLine } from "@/components/system/skeleton-line"

const weekdays = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const

/**
 * Progress while it loads, built from the page's own elements so each part
 * is the size and in the place of what replaces it. Fixed words show as
 * they are; every number waits as a bar.
 */
export function ProgressLoadingState() {
  return (
    <div
      aria-label="Loading Progress"
      className="pg exact-route-loading"
      role="status"
    >
      <span className="sr-only">Loading Progress</span>
      <header className="pg-head">
        <h1>Progress</h1>
        <p>
          <SkeletonLine width="13rem" />
        </p>
      </header>

      <section aria-hidden="true" className="pg-card pg-level">
        <span className="pg-ring">
          <svg viewBox="0 0 96 96">
            <circle className="pg-ring__track" cx="48" cy="48" r="42" />
          </svg>
          <span className="pg-ring__face">
            <strong>
              <SkeletonLine width="1.1em" />
            </strong>
            <small>Level</small>
          </span>
        </span>
        <div className="pg-level__copy">
          <strong>
            <SkeletonLine width="9rem" />
          </strong>
          <span>
            <SkeletonLine width="11rem" />
          </span>
        </div>
      </section>

      <section aria-hidden="true" className="pg-card pg-week">
        <div className="pg-card__head">
          <h2>This week</h2>
          <span>
            <SkeletonLine width="6rem" />
          </span>
        </div>
        <ol className="pg-week__bars">
          {weekdays.map((day, index) => (
            <li key={index}>
              <span className="pg-week__track">
                <span className="pg-week__bar" data-empty="true" />
              </span>
              <span className="pg-week__day">{day}</span>
            </li>
          ))}
        </ol>
      </section>

      <div aria-hidden="true" className="pg-pair">
        <section className="pg-card pg-tile">
          <div className="pg-tile__top">
            <h2 className="pg-tile__label">Today</h2>
          </div>
          <p className="pg-tile__value">
            <SkeletonLine width="3.5rem" />
          </p>
          <span className="pg-tile__note">points</span>
          <span className="pg-meter pg-meter--small" />
        </section>
        <section className="pg-card pg-tile">
          <div className="pg-tile__top">
            <h2 className="pg-tile__label">Streak</h2>
            <span className="pg-tile__best">
              <SkeletonLine width="2.6rem" />
            </span>
          </div>
          <p className="pg-tile__value">
            <SkeletonLine width="4.5rem" />
          </p>
          <ol className="pg-streak-days">
            {weekdays.map((day, index) => (
              <li data-state="ahead" key={index}>
                <span />
                {day[0]}
              </li>
            ))}
          </ol>
        </section>
      </div>

      <section aria-hidden="true" className="pg-wins">
        <h2 className="pg-wins__title">Recent wins</h2>
        <div className="pg-wins__day">
          <div className="pg-wins__day-head">
            <h3>
              <SkeletonLine width="3rem" />
            </h3>
            <span>
              <SkeletonLine width="4rem" />
            </span>
          </div>
          <ol className="pg-card pg-wins__list">
            {["70%", "40%"].map((width) => (
              <li key={width}>
                <span className="pg-win-icon" />
                <div>
                  <span className="pg-skel-title">
                    <SkeletonLine width={width} />
                  </span>
                  <span>
                    <SkeletonLine width="8rem" />
                  </span>
                </div>
                <strong>
                  <SkeletonLine width="1.8rem" />
                </strong>
              </li>
            ))}
          </ol>
        </div>
      </section>
    </div>
  )
}
