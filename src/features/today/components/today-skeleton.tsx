/**
 * Home's skeletons, built from the real page's own elements (the header,
 * week strip, summary card, tabs, timeline rows and focus card). Each bar
 * sits inside the text element it stands in for, so it takes that line's
 * exact height, and every box is the size and in the place of what
 * replaces it: the page fills in rather than jumps.
 */

/** A bar on its own text line: the line box keeps the real text's height
 * even where the parent is a grid or flex box. */
function Bar({ width }: Readonly<{ width: string }>) {
  return (
    <span aria-hidden="true" className="td-skel-line">
      <span className="td-skel" style={{ width }} />
    </span>
  )
}

const weekDays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const

/** The header and week strip, before the page knows the day or the name. */
export function TodayHeaderSkeleton() {
  return (
    <header aria-hidden="true" className="today-topbar">
      <div className="today-topbar__intro">
        <div className="today-topbar__row">
          <span className="today-topbar__date">
            <Bar width="8.5rem" />
          </span>
          <div className="today-topbar__actions">
            <span className="today-notification-button td-skel-button" />
            <span className="today-streak td-skel-button td-skel-button--wide" />
          </div>
        </div>
        <p className="today-topbar__title">
          <Bar width="76%" />
        </p>
      </div>
      <div className="today-date-nav">
        <span className="today-date-nav__arrow" />
        <div className="today-week">
          {weekDays.map((day) => (
            <span className="today-day" key={day}>
              <span className="today-day__name">
                <Bar width="1.5rem" />
              </span>
              <span className="today-day__num">
                <Bar width="1.15rem" />
              </span>
            </span>
          ))}
        </div>
        <span className="today-date-nav__arrow" />
      </div>
      <TodaySummarySkeleton />
    </header>
  )
}

/** The summary card: its ring on the left, three lines beside it. */
export function TodaySummarySkeleton() {
  return (
    <section
      aria-hidden="true"
      className="today-summary td-skel-card"
      data-variant="start"
    >
      <div className="today-summary__main">
        <span className="today-summary__ring td-skel-ring" />
        <div className="today-summary__copy">
          <p className="today-summary__label">
            <Bar width="5.5rem" />
          </p>
          <p className="today-summary__title">
            <Bar width="10.5rem" />
          </p>
          {/* "Up next: <task> at <time>" wraps to two lines on a phone. */}
          <p className="today-summary__next">
            <Bar width="12.5rem" />
            <Bar width="4.5rem" />
          </p>
        </div>
      </div>
    </section>
  )
}

/**
 * The day's lists under the summary: the tabs and a few timeline rows.
 * Left out for a day known to be empty, which shows neither.
 */
export function TodayListsSkeleton({ rows = 2 }: Readonly<{ rows?: number }>) {
  return (
    <>
      <div aria-hidden="true" className="today-controls">
        <nav className="today-status-tabs">
          {["4.2rem", "3.4rem", "2.8rem"].map((width) => (
            <span className="today-status-tab" key={width}>
              <Bar width={width} />
            </span>
          ))}
        </nav>
        <div className="home-filters">
          <span className="home-filter-toggle" />
        </div>
      </div>
      <div aria-hidden="true" className="home-task-lists">
        {/* The same bucket and section the real list uses, so the same rules
        apply: its heading stays hidden and the rows get the real gap. */}
        <div className="today-bucket" data-bucket="active">
          <section className="today-section" data-primary="true">
            <div className="today-section__heading" />
            <div className="today-section__cards today-timeline">
              {Array.from({ length: rows }, (_, index) => (
                <div className="today-timeline__row" key={index}>
                  <span className="today-timeline__time">
                    <strong>
                      <Bar width="2.1rem" />
                    </strong>
                    <small>
                      <Bar width="1.1rem" />
                    </small>
                    <small className="today-timeline__end">
                      <Bar width="2.4rem" />
                    </small>
                  </span>
                  <span className="today-timeline__node" />
                  <div className="today-card-shell">
                    <div className="today-card td-skel-card">
                      <div className="today-card__flipper">
                        <div className="today-card__front">
                          <div className="today-card__body">
                            <div className="today-card__copy">
                              <div className="today-card__heading-line">
                                <p className="today-card__title">
                                  <Bar width={index ? "38%" : "72%"} />
                                </p>
                              </div>
                            </div>
                            <span className="task-classification__trigger td-skel-chip">
                              <Bar width="3.6rem" />
                            </span>
                          </div>
                          <span className="today-card__check" />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </>
  )
}

/** The weekly focus card. */
export function TodayFocusSkeleton() {
  return (
    <div aria-hidden="true" className="today-focus td-skel-card">
      <span className="today-focus__summary">
        <span className="today-focus__total">
          <Bar width="4.5rem" />
        </span>
        <span className="today-focus__note">
          <Bar width="4rem" />
        </span>
      </span>
      <span className="today-focus__week td-skel-week" />
    </div>
  )
}
