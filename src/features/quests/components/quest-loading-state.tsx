import {
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  Search,
  SlidersHorizontal,
  Trash2,
} from "lucide-react"

import "@/app/styles/quest-studio.css"

import { LoadingPlaceholder } from "@/components/system/loading-placeholder"
import { PageHeading } from "@/components/system/page-heading"
import { SkeletonLine } from "@/components/system/skeleton-line"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"

export function QuestLoadingState({
  mode = "tasks",
}: Readonly<{ mode?: "cleared" | "tasks" }>) {
  return mode === "cleared" ? <ClearedLoadingState /> : <TasksLoadingState />
}

/**
 * Tasks while it loads: the New task form exactly as it first appears (its
 * defaults never depend on data), inert so nothing typed is lost when the
 * real one takes its place. Only the "added today" line waits as a bar.
 */
function TasksLoadingState() {
  return (
    <div
      aria-label="Loading Tasks"
      className="quest-studio-page exact-route-loading"
      role="status"
    >
      <span className="sr-only">Loading Tasks</span>
      <div className="quest-studio">
        <header className="quest-overview" data-view="create">
          <div className="quest-overview__copy">
            <h1>New task</h1>
            <p className="quest-overview__added">
              <SkeletonLine width="12.5rem" />
            </p>
          </div>
          <span aria-hidden="true" className="quest-overview__trash">
            <Trash2 />
          </span>
        </header>

        <section aria-hidden="true" className="quest-studio__panel" inert>
          <div className="quest-create-card">
            {/* A form, as on the page, which spaces its rows. Inert: it
            cannot be filled in or sent. */}
            <form className="grid gap-3.5">
              <div className="quest-fields">
                <div className="quest-fields__title">
                  <Label>Task title</Label>
                  <Input
                    placeholder="What needs doing?"
                    readOnly
                    tabIndex={-1}
                  />
                </div>
                <div className="quest-fields__description">
                  <Label>Description</Label>
                  <textarea
                    className="min-h-24 w-full resize-y rounded-control border border-input bg-surface-inset px-3 py-2 text-sm leading-6 text-ink outline-none placeholder:text-ink-muted"
                    placeholder="Notes (optional)"
                    readOnly
                    tabIndex={-1}
                  />
                </div>
                <div className="quest-fields__planning">
                  <fieldset className="quest-when">
                    <legend className="quest-when__label">When</legend>
                    <div className="restore-schedule-dialog__days quest-when__days">
                      <button tabIndex={-1} type="button">
                        Today
                      </button>
                      <button tabIndex={-1} type="button">
                        Tomorrow
                      </button>
                      <span className="restore-schedule-dialog__day-pick">
                        <Button
                          className="quest-date-trigger quest-date-trigger--empty"
                          tabIndex={-1}
                          type="button"
                          variant="outline"
                        >
                          <CalendarDays className="shrink-0" />
                          <span>Date</span>
                          <ChevronDown className="quest-date-trigger__chevron shrink-0" />
                        </Button>
                      </span>
                      <button aria-pressed="true" tabIndex={-1} type="button">
                        Anytime
                      </button>
                    </div>
                    <p className="restore-schedule-dialog__note quest-when__note">
                      No set time. It stays on your day until it&apos;s done.
                    </p>
                  </fieldset>
                  <div className="quest-pair">
                    {[
                      ["Priority", "Medium"],
                      ["Type", "No type"],
                    ].map(([label, value]) => (
                      <div className="quest-select" key={label}>
                        <span className="quest-select__text">
                          <span className="quest-select__label">{label}</span>
                          <span className="quest-select__value">
                            <span
                              data-empty={label === "Type" ? "" : undefined}
                            >
                              {value}
                            </span>
                          </span>
                        </span>
                        <ChevronDown className="quest-select__chevron" />
                      </div>
                    ))}
                  </div>
                </div>
                <details className="quest-fields__advanced">
                  <summary tabIndex={-1}>
                    <span>More options</span>
                    <small>Repeat, list</small>
                  </summary>
                </details>
              </div>
              <div className="quest-create-card__footer">
                <Button
                  className="quest-composer__submit"
                  tabIndex={-1}
                  type="button"
                >
                  Create Task
                </Button>
              </div>
            </form>
          </div>
        </section>
      </div>
    </div>
  )
}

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

function ClearedLoadingState() {
  return (
    <div
      aria-label="Loading Completed"
      className="grid gap-section exact-route-loading"
      role="status"
    >
      <span className="sr-only">Loading Completed</span>
      <PageHeading
        actions={<LoadingPlaceholder className="exact-loading__badge" />}
        as="h2"
        description="Review completed tasks and reopen anything that still needs attention."
        eyebrow="Archive"
        title="Completed"
      />
      <section aria-hidden="true" className="quest-search-tools">
        <div className="quest-search-tools__topline">
          <span>
            <SlidersHorizontal /> Refine your search
          </span>
          <small>Quick filters</small>
        </div>
        <div className="quest-search-tools__query">
          <label>What are you looking for?</label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-system-blue" />
            <LoadingPlaceholder className="exact-loading__search-input" />
          </div>
        </div>
        <div className="quest-search-tools__filters">
          {["Priority", "List", "Label", "Due date", "Sort"].map((label) => (
            <div className="quest-search-tools__field" key={label}>
              <label>{label}</label>
              <LoadingPlaceholder className="exact-loading__select" />
            </div>
          ))}
        </div>
      </section>
      <Card
        aria-hidden="true"
        className="quest-card border-border-soft bg-card/78 shadow-panel"
      >
        <CardHeader className="border-b border-border-soft pb-4">
          <div className="flex flex-col gap-3">
            <CardTitle className="text-lg">
              <LoadingPlaceholder className="exact-loading__line exact-loading__line--title" />
            </CardTitle>
            <div className="flex flex-wrap gap-2">
              <LoadingPlaceholder className="exact-loading__badge" />
              <LoadingPlaceholder className="exact-loading__badge" />
            </div>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4">
          <LoadingPlaceholder className="exact-loading__line exact-loading__line--body" />
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-ink-muted">
            <span className="flex items-center gap-1.5">
              <CalendarDays className="size-3.5" /> Cleared
              <LoadingPlaceholder className="exact-loading__inline-value" />
            </span>
          </div>
          <button
            className="inline-flex min-h-10 w-fit items-center gap-2 rounded-xl border border-border-soft px-4 font-semibold"
            disabled
          >
            <Check className="size-4" /> Reopen
          </button>
        </CardContent>
      </Card>
    </div>
  )
}
