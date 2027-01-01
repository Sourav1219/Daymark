import { fireEvent, render, screen, within } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { loadHomePages } from "@/features/today/application/home-actions"
import { HomeExperience } from "./home-experience"
import { claimTodayPromoAction } from "@/features/today/application/today-promo-actions"
import type { HomePage, TodayCard } from "@/features/today/types"

/** The task list only, not the summary card's "Up next" line. */
function taskList() {
  return within(document.querySelector(".home-task-lists") as HTMLElement)
}

const offline = vi.hoisted(() => vi.fn().mockReturnValue(null))
vi.mock("@/features/offline/components/offline-provider", () => ({
  useOptionalOffline: offline,
}))

// Mock router and dependencies
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}))
vi.mock("@/features/today/application/home-actions", () => ({
  loadHomeFacets: vi.fn().mockResolvedValue({ priorities: [], types: [] }),
  loadHomePage: vi.fn(),
  loadHomePages: vi
    .fn()
    .mockResolvedValue({ pages: [], facets: { priorities: [], types: [] } }),
}))
vi.mock("@/features/today/application/today-promo-actions", () => ({
  claimTodayPromoAction: vi.fn(),
}))

function createCard(
  id: string,
  title: string,
  description?: string,
): TodayCard {
  return {
    id,
    title,
    description: description ?? null,
    steps: 0,
    priority: "medium",
    status: "open",
    timeLabel: "Today",
    version: 1,
    taskType: "work",
    customType: null,
  }
}

const mockInitialPages: readonly HomePage[] = [
  {
    bucket: "active",
    hasMore: false,
    offset: 0,
    cards: [
      createCard("1", "Buy groceries", "Milk, bread, eggs"),
      createCard("2", "Client contract review", "Important contract for Q3"),
      createCard("3", "Reply to client email", "Follow up on onboarding"),
      createCard("4", "Design sprint planning", "Prepare Miro board"),
    ],
  },
  { bucket: "completed", hasMore: false, offset: 0, cards: [] },
  { bucket: "missed", hasMore: false, offset: 0, cards: [] },
  {
    bucket: "deleted",
    hasMore: false,
    offset: 0,
    cards: [createCard("deleted-1", "Archived task")],
  },
]

describe("HomeExperience instant case-insensitive search", () => {
  it("distinguishes a failed server search from no matches and lets the user retry", async () => {
    vi.mocked(loadHomePages).mockRejectedValueOnce(new Error("offline"))
    render(
      <HomeExperience
        activeLabelId="any"
        facets={{ priorities: [], types: [] }}
        history={[]}
        inbox={{ dueSoonQuests: [] }}
        initialPages={mockInitialPages}
        labels={[]}
        referenceNow="2026-09-06T00:00:00.000Z"
        selectedDate="2026-09-06"
        streak={3}
        timezone="UTC"
        todayDate="2026-09-06"
      />,
    )
    fireEvent.click(
      screen.getByRole("button", { name: "Search and filter tasks" }),
    )
    fireEvent.change(screen.getByRole("searchbox", { name: "Search tasks" }), {
      target: { value: "remote" },
    })
    const retry = await screen.findByRole(
      "button",
      { name: "Retry" },
      { timeout: 2500 },
    )
    expect(screen.queryByText(/No tasks matching/)).toBeNull()
    fireEvent.click(retry)
    expect(await screen.findByText(/No tasks matching/)).toBeVisible()
  })
  it("filters and sorts tasks instantly without case sensitivity on 1-2 letters", () => {
    render(
      <HomeExperience
        activeLabelId="any"
        facets={{
          priorities: ["medium"],
          types: [{ customType: null, taskType: "work" }],
        }}
        history={[]}
        inbox={{ dueSoonQuests: [] }}
        initialPages={mockInitialPages}
        labels={[]}
        referenceNow="2026-09-06T00:00:00.000Z"
        selectedDate="2026-09-06"
        streak={3}
        timezone="UTC"
        todayDate="2026-09-06"
      />,
    )

    // All initial cards are visible
    expect(screen.getAllByText("Buy groceries")[0]).toBeVisible()
    expect(screen.getAllByText("Client contract review")[0]).toBeVisible()
    expect(screen.getAllByText("Reply to client email")[0]).toBeVisible()
    expect(screen.getAllByText("Design sprint planning")[0]).toBeVisible()
    expect(screen.queryByText("Recently deleted")).not.toBeInTheDocument()
    expect(screen.queryByText("Archived task")).not.toBeInTheDocument()

    // Open search
    const searchTrigger = screen.getByRole("button", {
      name: "Search and filter tasks",
    })
    fireEvent.click(searchTrigger)

    const searchInput = screen.getByRole("searchbox", { name: "Search tasks" })

    // 1. Type uppercase "CL" (testing case-insensitivity on 2 letters)
    fireEvent.change(searchInput, { target: { value: "CL" } })

    // Instant match on "CL": Client contract review & Reply to client email match!
    expect(screen.getAllByText("Client contract review")[0]).toBeVisible()
    expect(screen.getAllByText("Reply to client email")[0]).toBeVisible()
    // Non-matching tasks disappear immediately!
    expect(taskList().queryByText("Buy groceries")).toBeNull()
    expect(taskList().queryByText("Design sprint planning")).toBeNull()

    // Verify ranking: "Client contract review" (title starts with "CL") is ordered before "Reply to client email"
    const articles = screen.getAllByRole("article")
    expect(articles[0]).toHaveTextContent("Client contract review")
    expect(articles[1]).toHaveTextContent("Reply to client email")

    // 2. Type "b" (testing 1 letter)
    fireEvent.change(searchInput, { target: { value: "b" } })
    // "Buy groceries" (starts with B) must be first
    expect(screen.getAllByText("Buy groceries")[0]).toBeVisible()
    const bArticles = screen.getAllByRole("article")
    expect(bArticles[0]).toHaveTextContent("Buy groceries")

    // 3. Clear search restores all tasks
    const clearBtn = screen.getByRole("button", { name: "Clear search" })
    fireEvent.click(clearBtn)
    expect(screen.getAllByText("Buy groceries")[0]).toBeVisible()
    expect(screen.getAllByText("Client contract review")[0]).toBeVisible()
    expect(screen.getAllByText("Reply to client email")[0]).toBeVisible()
    expect(screen.getAllByText("Design sprint planning")[0]).toBeVisible()
  })

  it("enforces mutual exclusivity so tasks do not appear simultaneously in Missed and Completed", () => {
    const pagesWithDuplicateTitle: readonly HomePage[] = [
      { bucket: "active", hasMore: false, offset: 0, cards: [] },
      {
        bucket: "missed",
        hasMore: false,
        offset: 0,
        cards: [
          {
            ...createCard("missed-1", "Test Task 1"),
            status: "failed",
            dueAt: "2026-09-06T15:00:00.000Z",
            recurrenceSeriesId: "series-1",
          },
        ],
      },
      {
        bucket: "completed",
        hasMore: false,
        offset: 0,
        cards: [
          {
            ...createCard("completed-1", "Test Task 1"),
            status: "completed",
            completedAt: "2026-09-06T10:00:00.000Z",
            recurrenceSeriesId: "series-1",
          },
          {
            ...createCard("completed-2", "Test Task 2"),
            status: "completed",
            completedAt: "2026-09-06T11:00:00.000Z",
          },
        ],
      },
      { bucket: "deleted", hasMore: false, offset: 0, cards: [] },
    ]

    render(
      <HomeExperience
        activeLabelId="any"
        facets={{
          priorities: ["medium"],
          types: [{ customType: null, taskType: "work" }],
        }}
        history={[]}
        inbox={{ dueSoonQuests: [] }}
        initialPages={pagesWithDuplicateTitle}
        labels={[]}
        referenceNow="2026-09-06T18:00:00.000Z"
        selectedDate="2026-09-06"
        streak={3}
        timezone="UTC"
        todayDate="2026-09-06"
      />,
    )

    // The finished occurrence of the repeating "Test Task 1" gives way to the
    // missed occurrence of the same series.
    const task1Elements = screen.getAllByText("Test Task 1")
    expect(task1Elements).toHaveLength(1)

    // "Test Task 2" (which is completed) remains visible in Completed
    expect(screen.getByText("Test Task 2")).toBeVisible()
  })

  it("keeps a completed task visible when an unrelated open task shares its title", () => {
    const pages: readonly HomePage[] = [
      {
        bucket: "active",
        hasMore: false,
        offset: 0,
        cards: [createCard("evening", "Workout")],
      },
      { bucket: "missed", hasMore: false, offset: 0, cards: [] },
      {
        bucket: "completed",
        hasMore: false,
        offset: 0,
        cards: [
          {
            ...createCard("morning", "Workout"),
            completedAt: "2026-09-06T07:00:00.000Z",
            status: "completed",
          },
        ],
      },
      { bucket: "deleted", hasMore: false, offset: 0, cards: [] },
    ]

    render(
      <HomeExperience
        activeLabelId="any"
        facets={{
          priorities: ["medium"],
          types: [{ customType: null, taskType: "work" }],
        }}
        history={[]}
        inbox={{ dueSoonQuests: [] }}
        initialPages={pages}
        labels={[]}
        referenceNow="2026-09-06T18:00:00.000Z"
        selectedDate="2026-09-06"
        streak={3}
        timezone="UTC"
        todayDate="2026-09-06"
      />,
    )

    expect(taskList().getAllByText("Workout")).toHaveLength(2)
  })
})

describe("HomeExperience Trash row", () => {
  function renderHome(props: { deletedToday?: number; selectedDate?: string }) {
    return render(
      <HomeExperience
        activeLabelId="any"
        facets={{ priorities: [], types: [] }}
        history={[]}
        inbox={{ dueSoonQuests: [] }}
        initialPages={mockInitialPages}
        labels={[]}
        referenceNow="2026-09-06T00:00:00.000Z"
        selectedDate={props.selectedDate ?? "2026-09-06"}
        streak={3}
        timezone="UTC"
        todayDate="2026-09-06"
        deletedToday={props.deletedToday}
      />,
    )
  }

  it("shows Deleted today under the lists while Trash holds today's deletions", () => {
    renderHome({ deletedToday: 2 })

    const row = screen.getByRole("link", { name: /Deleted today · 2/u })
    expect(row).toHaveAttribute("href", "/trash")
    expect(row).toHaveTextContent("Restore")
  })

  it("leaves it out when nothing was deleted today, and on other days", () => {
    const { unmount } = renderHome({ deletedToday: 0 })
    expect(screen.queryByRole("link", { name: /Deleted today/u })).toBeNull()
    unmount()

    renderHome({ deletedToday: 2, selectedDate: "2026-09-07" })
    expect(screen.queryByRole("link", { name: /Deleted today/u })).toBeNull()
  })
})

describe("HomeExperience daily streak card", () => {
  function renderToday(pages: readonly HomePage[]) {
    return render(
      <HomeExperience
        activeLabelId="any"
        facets={{ priorities: [], types: [] }}
        history={[]}
        inbox={{ dueSoonQuests: [] }}
        initialPages={pages}
        labels={[]}
        referenceNow="2026-09-06T00:00:00.000Z"
        selectedDate="2026-09-06"
        streak={3}
        timezone="UTC"
        todayDate="2026-09-06"
      />,
    )
  }

  it("counts a queued offline completion in the ring without shrinking the plan", () => {
    offline.mockReturnValue({
      isOffline: true,
      offlineCompletedIds: new Set(["1"]),
    })
    try {
      const { container } = renderToday(mockInitialPages)
      expect(
        container.querySelector(".today-summary__ring-label"),
      ).toHaveTextContent("1/4")
      expect(screen.getByText("3 tasks to go")).toBeVisible()
    } finally {
      offline.mockReturnValue(null)
    }
  })

  it("asks for the day's streak card while nothing is finished yet", () => {
    vi.mocked(claimTodayPromoAction).mockClear()
    renderToday(mockInitialPages)

    expect(claimTodayPromoAction).toHaveBeenCalled()
  })

  it("leaves it out once a task is finished today, keeping its daily claim", () => {
    vi.mocked(claimTodayPromoAction).mockClear()
    renderToday([
      ...mockInitialPages.filter((page) => page.bucket !== "completed"),
      {
        bucket: "completed",
        cards: [
          { ...createCard("done-1", "Already done"), status: "completed" },
        ],
        hasMore: false,
        offset: 0,
      },
    ])

    expect(claimTodayPromoAction).not.toHaveBeenCalled()
  })
})
