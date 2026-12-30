"use client"

import { type ReactNode, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { Popover } from "radix-ui"
import {
  ChevronDown,
  Tag,
  Flag,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react"
import { typeLabels } from "@/features/quests/domain/classification"
import type { QuestPriority } from "@/features/quests/domain/types"
import type { HomeFacets, HomeFilters } from "@/features/today/types"

/** Most urgent first in the filter card. */
const priorityOrder: readonly QuestPriority[] = [
  "critical",
  "high",
  "medium",
  "low",
]

const priorityLabels: Record<QuestPriority, string> = {
  low: "Low",
  medium: "Medium",
  high: "High",
  critical: "Critical",
}

function PriorityFlag({ priority }: { priority: QuestPriority }) {
  return (
    <Flag
      aria-hidden="true"
      className="home-filter-flag"
      data-priority={priority}
      size={15}
    />
  )
}

function FilterPicker({
  label,
  value,
  marker,
  onClear,
  children,
}: {
  label: "Type" | "Priority"
  value: string | null
  marker: ReactNode
  onClear: () => void
  children: ReactNode[]
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const isType = label === "Type"
  const Icon = isType ? Tag : Flag
  return (
    <Popover.Root>
      <Popover.Anchor asChild>
        <div className="home-filter-picker" data-active={Boolean(value)}>
          <Popover.Trigger
            disabled={children.length === 0}
            ref={trigger}
            aria-label={value ? `${label}, ${value}` : label}
          >
            {value ? marker : <Icon aria-hidden="true" />}
            <span className="home-filter-value">{value ?? label}</span>
            {!value && <ChevronDown aria-hidden="true" />}
          </Popover.Trigger>
          {value && (
            <button
              type="button"
              aria-label={`Remove ${value} filter`}
              onClick={() => {
                trigger.current?.focus({ preventScroll: true })
                onClear()
              }}
            >
              <X aria-hidden="true" />
            </button>
          )}
        </div>
      </Popover.Anchor>
      <Popover.Content
        className="home-filter-options"
        aria-label={label}
        align={isType ? "start" : "end"}
        sideOffset={7}
        collisionPadding={8}
      >
        <div role="group" aria-label={isType ? "Task type" : "Priority"}>
          {children}
        </div>
      </Popover.Content>
    </Popover.Root>
  )
}

export function TodayFilters({
  activeLabelId,
  facets = { priorities: [], types: [] },
  labels,
  selectedDate,
  filters = {
    customType: null,
    taskType: "any",
    priority: "any",
    labelId: activeLabelId,
  },
  onChange,
}: Readonly<{
  activeLabelId: string
  facets?: HomeFacets
  selectedDate?: string
  labels: readonly { id: string; name: string }[]
  filters?: HomeFilters
  onChange?: (filters: HomeFilters) => void
}>) {
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [open, setOpen] = useState(Boolean(filters.search?.trim()))
  const [searchDraft, setSearchDraft] = useState(filters.search ?? "")
  const searchInputRef = useRef<HTMLInputElement>(null)
  const searchTriggerRef = useRef<HTMLButtonElement>(null)
  const lastEmittedSearch = useRef<string | undefined>(filters.search)

  // Only synchronize if the search filter was changed externally (e.g. clicking "All" or "Clear filters")
  useEffect(() => {
    if (filters.search !== lastEmittedSearch.current) {
      lastEmittedSearch.current = filters.search
      setSearchDraft(filters.search ?? "")
      if (filters.search?.trim()) {
        // External filter changes intentionally synchronize this controlled UI state.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setOpen(true)
      }
    }
  }, [filters.search])

  useEffect(() => {
    if (open) searchInputRef.current?.focus()
  }, [open])

  function applySearch(term: string) {
    const clean = term.trim()
    lastEmittedSearch.current = clean || undefined
    onChange?.({
      ...filters,
      search: clean || undefined,
    })
  }

  function handleDraftChange(value: string) {
    setSearchDraft(value)
    const clean = value.trim()
    lastEmittedSearch.current = clean || undefined
    onChange?.({
      ...filters,
      search: clean || undefined,
    })
  }

  function handleClear() {
    setSearchDraft("")
    lastEmittedSearch.current = undefined
    onChange?.({
      ...filters,
      search: undefined,
    })
    searchInputRef.current?.focus()
  }

  // The input stays mounted so a second tap can reverse the glide in place.
  function closeTray() {
    searchTriggerRef.current?.focus({ preventScroll: true })
    setOpen(false)
    setFiltersOpen(false)
    setSearchDraft("")
    lastEmittedSearch.current = undefined
    onChange?.({
      ...filters,
      search: undefined,
    })
  }

  const hasFilters = filters.taskType !== "any" || filters.priority !== "any"
  const typeLabel =
    filters.taskType === "any"
      ? null
      : filters.taskType === "custom"
        ? (filters.customType ?? "Custom")
        : typeLabels[filters.taskType]
  const showCard = open && filtersOpen

  function clearFilters() {
    onChange?.({
      ...filters,
      customType: null,
      taskType: "any",
      priority: "any",
    })
  }

  return (
    <div className="home-filters" data-open={open}>
      {/* Open: the search field takes the lists' place in the same row. */}
      <div
        className="home-search-field"
        inert={!open}
        aria-hidden={!open}
        onClick={() => searchInputRef.current?.focus()}
      >
        <Search aria-hidden="true" className="home-search-field__icon" />
        <input
          aria-label="Search tasks"
          autoCapitalize="none"
          autoComplete="off"
          autoCorrect="off"
          className="home-search-field__input"
          onChange={(event) => handleDraftChange(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              applySearch(searchDraft)
            }
            if (event.key === "Escape") {
              event.preventDefault()
              closeTray()
            }
          }}
          placeholder="Search tasks"
          ref={searchInputRef}
          spellCheck={false}
          type="search"
          value={searchDraft}
        />
        {searchDraft ? (
          <button
            aria-label="Clear search"
            className="home-search-field__clear"
            onClick={(event) => {
              event.stopPropagation()
              handleClear()
            }}
            type="button"
          >
            <X aria-hidden="true" />
          </button>
        ) : null}
        <button
          aria-controls="home-filter-card"
          aria-expanded={filtersOpen}
          aria-label="Filters"
          className="home-filter-button"
          data-active={hasFilters || undefined}
          onClick={(event) => {
            event.stopPropagation()
            setFiltersOpen(!filtersOpen)
          }}
          type="button"
        >
          <SlidersHorizontal aria-hidden="true" />
        </button>
      </div>
      <button
        aria-expanded={open}
        aria-label={open ? "Close search" : "Search and filter tasks"}
        className="home-filter-toggle"
        data-active={hasFilters || undefined}
        id="home-search-trigger"
        onClick={() => {
          if (open) closeTray()
          else setOpen(true)
        }}
        ref={searchTriggerRef}
        type="button"
      >
        <X aria-hidden="true" />
        {hasFilters && !open ? (
          <span aria-hidden="true" className="home-filter-toggle__dot" />
        ) : null}
      </button>
      {showCard ? (
        <section
          aria-label="Filters"
          className="home-filter-card"
          id="home-filter-card"
        >
          {!hasFilters && !facets.types.length && !facets.priorities.length && (
            <p className="home-filter-card__empty">
              Give a task a type or priority to filter by it.
            </p>
          )}
          {facets.types.length > 0 || typeLabel ? (
            <FilterPicker
              label="Type"
              value={typeLabel}
              marker={
                <span
                  aria-hidden="true"
                  className="home-filter-dot"
                  data-type={filters.taskType}
                />
              }
              onClear={() =>
                onChange?.({ ...filters, taskType: "any", customType: null })
              }
            >
              {facets.types.map((facet) => {
                const label =
                  facet.taskType === "custom"
                    ? (facet.customType ?? "Custom")
                    : typeLabels[facet.taskType]
                const picked =
                  filters.taskType === facet.taskType &&
                  (facet.taskType !== "custom" ||
                    filters.customType === facet.customType)
                return (
                  <Popover.Close
                    aria-pressed={picked}
                    key={`${facet.taskType}:${facet.customType ?? ""}`}
                    onClick={() =>
                      onChange?.(
                        picked
                          ? { ...filters, customType: null, taskType: "any" }
                          : {
                              ...filters,
                              customType:
                                facet.taskType === "custom"
                                  ? facet.customType
                                  : null,
                              taskType: facet.taskType,
                            },
                      )
                    }
                    type="button"
                  >
                    <span
                      aria-hidden="true"
                      className="home-filter-dot"
                      data-type={facet.taskType}
                    />
                    {label}
                  </Popover.Close>
                )
              })}
            </FilterPicker>
          ) : null}
          {facets.priorities.length > 0 || filters.priority !== "any" ? (
            <FilterPicker
              label="Priority"
              value={
                filters.priority === "any"
                  ? null
                  : priorityLabels[filters.priority]
              }
              marker={
                filters.priority !== "any" && (
                  <PriorityFlag priority={filters.priority} />
                )
              }
              onClear={() => onChange?.({ ...filters, priority: "any" })}
            >
              {priorityOrder
                .filter((priority) => facets.priorities.includes(priority))
                .map((priority) => {
                  const picked = filters.priority === priority
                  return (
                    <Popover.Close
                      aria-pressed={picked}
                      key={priority}
                      onClick={() =>
                        onChange?.({
                          ...filters,
                          priority: picked ? "any" : priority,
                        })
                      }
                      type="button"
                    >
                      <PriorityFlag priority={priority} />
                      {priorityLabels[priority]}
                    </Popover.Close>
                  )
                })}
            </FilterPicker>
          ) : null}
        </section>
      ) : null}
      {hasFilters && !showCard ? (
        <div
          aria-label="Active filters"
          className="home-filter-applied"
          role="group"
        >
          {typeLabel ? (
            <button
              aria-label={`Remove ${typeLabel} filter`}
              onClick={() =>
                onChange?.({ ...filters, customType: null, taskType: "any" })
              }
              type="button"
            >
              {typeLabel}
              <X aria-hidden="true" />
            </button>
          ) : null}
          {filters.priority !== "any" ? (
            <button
              aria-label={`Remove ${priorityLabels[filters.priority]} filter`}
              onClick={() => onChange?.({ ...filters, priority: "any" })}
              type="button"
            >
              {priorityLabels[filters.priority]}
              <X aria-hidden="true" />
            </button>
          ) : null}
          <button
            className="home-filter-applied__clear"
            onClick={clearFilters}
            type="button"
          >
            Clear
          </button>
        </div>
      ) : null}
      {labels.length > 0 ? (
        <nav aria-label="Filter by label" className="home-labels">
          {activeLabelId !== "any" ? (
            <Link href={{ pathname: "/today", query: { date: selectedDate } }}>
              All labels
            </Link>
          ) : null}
          {labels.map((label) => (
            <Link
              aria-current={activeLabelId === label.id ? "true" : undefined}
              href={{
                pathname: "/today",
                query: { date: selectedDate, labelId: label.id },
              }}
              key={label.id}
            >
              {label.name}
            </Link>
          ))}
        </nav>
      ) : null}
    </div>
  )
}
