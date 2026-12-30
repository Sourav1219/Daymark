import "@/app/styles/today-page.css"
import "@/app/styles/today-redesign.css"

import {
  TodayFocusSkeleton,
  TodayHeaderSkeleton,
  TodayListsSkeleton,
} from "@/features/today/components/today-skeleton"

function LoadingLine({ className = "" }: Readonly<{ className?: string }>) {
  return <span className={`today-loading__surface ${className}`} />
}

/**
 * Home while it loads: the real page's layout (header, week strip, summary,
 * lists and focus card) with soft bars where the words go, so the page
 * fills in where it stands.
 */
export function TodayLoadingState() {
  return (
    <div
      aria-label="Loading your day"
      className="today-page today-loading"
      role="status"
    >
      <span className="sr-only">Loading your day</span>
      <TodayHeaderSkeleton />
      <TodayListsSkeleton />
      <TodayFocusSkeleton />
    </div>
  )
}

export function DailyStudyHistoryLoading() {
  return (
    <section
      aria-label="Loading study history"
      className="today-section daily-study today-loading__study"
      role="status"
    >
      <span className="sr-only">Loading study history</span>
      <div aria-hidden="true" className="today-section__heading">
        <LoadingLine className="today-loading__study-title" />
        <LoadingLine className="today-loading__count" />
      </div>
      <div aria-hidden="true" className="today-loading__study-card">
        <LoadingLine className="today-loading__study-icon" />
        <span className="today-loading__card-copy">
          <LoadingLine className="today-loading__study-line" />
          <LoadingLine className="today-loading__study-subline" />
        </span>
      </div>
    </section>
  )
}
