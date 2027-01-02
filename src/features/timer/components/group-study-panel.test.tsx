import { act, fireEvent, render, screen, within } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { GroupStudySessionView } from "@/features/timer/domain/types"

import { GroupStudyPanel } from "./group-study-panel"

const mocks = vi.hoisted(() => ({ refresh: vi.fn() }))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}))

const actions = vi.hoisted(() => ({
  cancelJoinRequestAction: vi.fn(async () => ({
    data: { roomId: "r" },
    ok: true,
  })),
  createGroupStudyAction: vi.fn(async () => ({
    data: {
      joinCode: "K7M4QX2P",
      roomId: "r1",
      status: "joined",
      subject: "Physics revision",
      timerSessionId: "t1",
      timerVersion: 1,
    },
    ok: true,
  })),
  endGroupStudySessionAction: vi.fn(async () => ({
    data: {
      hostElapsedMs: 2_580_000,
      participantCount: 2,
      roomId: "01991f54-a6d7-7000-8000-000000000001",
      roomName: "Focus room",
    },
    ok: true,
  })),
  joinGroupStudyAction: vi.fn(async () => ({
    data: { status: "joined", subject: "Review" },
    ok: true,
  })),
  moderateGroupStudyParticipantAction: vi.fn(async () => ({ ok: true })),
}))

vi.mock("@/features/timer/application/actions", async (original) => ({
  ...(await original<object>()),
  ...actions,
}))

class EventSourceStub {
  static readonly CLOSED = 2
  static readonly CONNECTING = 0
  static readonly OPEN = 1

  static instances: EventSourceStub[] = []

  onerror: ((event: Event) => void) | null = null
  onopen: ((event: Event) => void) | null = null
  readyState = EventSourceStub.CONNECTING

  constructor(readonly url: string) {
    EventSourceStub.instances.push(this)
  }

  addEventListener() {}

  close() {
    this.readyState = EventSourceStub.CLOSED
  }
}

const sharedSession: GroupStudySessionView = {
  activities: [],
  createdAt: "2026-09-09T10:00:00.000Z",
  id: "01991f54-a6d7-7000-8000-000000000001",
  isHost: true,
  joinCode: "TRACK1",
  joinLocked: false,
  joinRequests: [],
  name: "Focus room",
  participantLimit: 8,
  participants: [
    {
      accumulatedMs: 0,
      id: "01991f54-a6d7-7000-8000-000000000002",
      isCurrentUser: true,
      isHost: true,
      joinedAt: "2026-09-09T10:00:00.000Z",
      lastStartedAt: "2026-09-09T10:00:00.000Z",
      name: "Test User",
      status: "running",
      subject: "Review",
      timerSessionId: "01991f54-a6d7-7000-8000-000000000003",
      userId: "01991f54-a6d7-7000-8000-000000000004",
    },
    {
      accumulatedMs: 0,
      id: "01991f54-a6d7-7000-8000-000000000005",
      isCurrentUser: false,
      isHost: false,
      joinedAt: "2026-09-09T10:00:00.000Z",
      lastStartedAt: "2026-09-09T10:00:00.000Z",
      name: "Asha Kumar",
      status: "running",
      subject: "Algebra",
      timerSessionId: "01991f54-a6d7-7000-8000-000000000006",
      userId: "01991f54-a6d7-7000-8000-000000000007",
    },
  ],
  subject: "Review",
  version: 1,
}

function renderPanel() {
  return render(
    <GroupStudyPanel
      hasActiveTimer={true}
      nowMs={Date.parse("2026-09-09T10:01:00.000Z")}
      pendingJoinRequest={null}
      sharedHistory={[]}
      sharedSession={sharedSession}
      timezone="UTC"
    />,
  )
}

function groupPollCalls() {
  return vi
    .mocked(fetch)
    .mock.calls.filter(([input]) => String(input).includes("/group-poll"))
}

describe("GroupStudyPanel realtime fallback", () => {
  beforeEach(() => {
    vi.useFakeTimers()
    EventSourceStub.instances = []
    mocks.refresh.mockClear()
    vi.stubGlobal("EventSource", EventSourceStub)
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) =>
        String(input).includes("/group-poll")
          ? Response.json({
              activityCount: 0,
              joinRequestCount: 0,
              participantCount: 2,
              status: "active",
              version: 1,
            })
          : new Response(null, { status: 204 }),
      ),
    )
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("does not poll the database while realtime is connected", async () => {
    renderPanel()
    const events = EventSourceStub.instances[0]

    await act(async () => {
      if (!events) throw new Error("EventSource was not created")
      events.readyState = EventSourceStub.OPEN
      events.onopen?.(new Event("open"))
      await vi.advanceTimersByTimeAsync(30_000)
    })

    expect(groupPollCalls()).toHaveLength(0)
  })

  it("starts polling only when realtime is unavailable", async () => {
    renderPanel()
    const events = EventSourceStub.instances[0]

    await act(async () => {
      if (!events) throw new Error("EventSource was not created")
      events.readyState = EventSourceStub.CLOSED
      events.onerror?.(new Event("error"))
      await Promise.resolve()
    })
    expect(groupPollCalls()).toHaveLength(1)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(groupPollCalls()).toHaveLength(2)
    // A second participant can still pause while room settings remain stable.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })
    expect(groupPollCalls()).toHaveLength(3)
  })

  it("refreshes once and stops polling when membership ends", async () => {
    renderPanel()
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 204 }))
    const events = EventSourceStub.instances[0]!
    await act(async () => {
      events.readyState = EventSourceStub.CLOSED
      events.onerror?.(new Event("error"))
      await vi.advanceTimersByTimeAsync(30_000)
    })
    expect(groupPollCalls()).toHaveLength(1)
    expect(mocks.refresh).toHaveBeenCalledOnce()
  })

  it("falls back after three seconds when realtime never opens", async () => {
    renderPanel()

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_000)
    })

    expect(groupPollCalls()).toHaveLength(1)
  })

  it("toggles privacy mode to mask subjects as 'Focusing' and shows compact pill notice", async () => {
    const {
      getAllByRole,
      getAllByText,
      getByRole,
      getByText,
      queryAllByText,
      queryByRole,
    } = renderPanel()

    // Initially displays the actual subject "Review" for room and participant
    expect(getByText("Focus room")).toBeDefined()
    expect(getAllByText("Review").length).toBe(2)
    expect(queryByRole("dialog")).toBeNull()

    // Find and click the privacy toggle to enable
    const privacyButtons = getAllByRole("button", {
      name: /Enable privacy mode/i,
    })
    expect(privacyButtons.length).toBeGreaterThanOrEqual(1)

    await act(async () => {
      privacyButtons[0]?.click()
    })

    // Masked mode shows "Focusing" instead of the private subject
    expect(queryAllByText("Review")).toHaveLength(0)

    // Non-blocking compact pill replaces the giant blocking modal
    expect(queryByRole("dialog")).toBeNull()
    expect(getByRole("status")).toHaveTextContent(
      "Privacy mode on. Subjects are masked as Focusing.",
    )
    expect(getByText("Hidden")).toBeDefined()

    // Dismiss the enabled pill
    await act(async () => {
      getByRole("button", { name: "Dismiss" }).click()
    })
    expect(queryByRole("status")).toBeNull()

    // Click toggle again to disable privacy mode
    const disableButtons = getAllByRole("button", {
      name: /Disable privacy mode/i,
    })
    expect(disableButtons.length).toBeGreaterThanOrEqual(1)

    await act(async () => {
      disableButtons[0]?.click()
    })

    // Original subjects restored
    expect(getAllByText("Review").length).toBe(2)

    // Non-blocking pill for disabled state
    expect(queryByRole("dialog")).toBeNull()
    expect(getByRole("status")).toHaveTextContent(
      "Privacy mode off. Study subjects are visible.",
    )
    expect(getByText("Visible")).toBeDefined()

    await act(async () => {
      getByRole("button", { name: "Dismiss" }).click()
    })
    expect(queryByRole("status")).toBeNull()
  })
})

describe("GroupStudyPanel, outside a room", () => {
  beforeEach(() => {
    vi.stubGlobal("EventSource", EventSourceStub)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 })),
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    window.history.replaceState(null, "", "/")
  })

  function lobby(props: Partial<Parameters<typeof GroupStudyPanel>[0]> = {}) {
    return render(
      <div id="app-device-viewport">
        <GroupStudyPanel
          hasActiveTimer={false}
          nowMs={Date.parse("2026-09-09T10:01:00.000Z")}
          pendingJoinRequest={null}
          sharedHistory={[]}
          sharedSession={null}
          timezone="UTC"
          viewerName="Asha Kumar"
          {...props}
        />
      </div>,
    )
  }

  it("opens Start in a sheet with a name suggested, and Join waits for a full code", async () => {
    lobby({ suggestions: ["Physics revision"] })
    fireEvent.click(screen.getByRole("button", { name: /^Study together/u }))
    const sheet = await screen.findByRole("dialog", { name: "Study together" })

    expect(within(sheet).getByLabelText("Room name")).toHaveValue("Asha's room")
    fireEvent.click(
      within(sheet).getByRole("button", { name: "Physics revision" }),
    )
    expect(within(sheet).getByLabelText("What you'll study")).toHaveValue(
      "Physics revision",
    )

    fireEvent.click(
      within(sheet).getByRole("tab", { name: "Join with a code" }),
    )
    const join = within(sheet).getByRole("button", { name: "Join room" })
    fireEvent.change(within(sheet).getByLabelText("Room code"), {
      target: { value: "k7m4" },
    })
    expect(within(sheet).getByLabelText("Room code")).toHaveValue("K7M4")
    expect(join).toBeDisabled()
    fireEvent.change(within(sheet).getByLabelText("Room code"), {
      target: { value: "k7m4qx2p" },
    })
    expect(join).toBeEnabled()
  })

  it("opens Join with the code from an invite link", async () => {
    window.history.replaceState(null, "", "/timer?join=K7M4QX2P")
    lobby()
    const sheet = await screen.findByRole("dialog", { name: "Study together" })
    expect(within(sheet).getByLabelText("Room code")).toHaveValue("K7M4QX2P")
    expect(window.location.search).toBe("")
  })

  it("lets you withdraw a request while waiting", async () => {
    lobby({
      pendingJoinRequest: {
        createdAt: "2026-09-09T10:00:00.000Z",
        id: "01991f54-a6d7-7000-8000-0000000000aa",
        name: "",
        roomName: "Systems room",
        userId: "me",
      },
    })
    expect(screen.getByText("Systems room")).toBeInTheDocument()
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Cancel request" }))
    })
    expect(actions.cancelJoinRequestAction).toHaveBeenCalledWith({
      requestId: "01991f54-a6d7-7000-8000-0000000000aa",
    })
  })

  it("shows a compact created pill after starting a room", async () => {
    lobby({ suggestions: ["Physics revision"] })
    fireEvent.click(screen.getByRole("button", { name: /^Study together/u }))
    const sheet = await screen.findByRole("dialog", { name: "Study together" })
    fireEvent.change(within(sheet).getByLabelText("What you'll study"), {
      target: { value: "Physics revision" },
    })
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "Start room" }))
    })
    expect(actions.createGroupStudyAction).toHaveBeenCalled()
    expect(screen.getByRole("status")).toHaveTextContent(
      "Room created. Code K7M4QX2P.",
    )
  })
})

describe("GroupStudyPanel, in a room", () => {
  beforeEach(() => {
    vi.stubGlobal("EventSource", EventSourceStub)
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(null, { status: 204 })),
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  it("leads with the code when you're alone", () => {
    render(
      <GroupStudyPanel
        hasActiveTimer
        nowMs={Date.parse("2026-09-09T10:01:00.000Z")}
        pendingJoinRequest={null}
        sharedHistory={[]}
        sharedSession={{
          ...sharedSession,
          participants: sharedSession.participants.slice(0, 1),
        }}
        timezone="UTC"
      />,
    )
    expect(screen.getByText(/Live · just you/u)).toBeInTheDocument()
    expect(
      screen.getByRole("button", { name: "Share link" }),
    ).toBeInTheDocument()
  })

  it("asks before leaving, then leaves", async () => {
    const onLeave = vi.fn()
    render(
      <div id="app-device-viewport">
        <GroupStudyPanel
          hasActiveTimer
          nowMs={Date.parse("2026-09-09T10:43:00.000Z")}
          onLeave={onLeave}
          pendingJoinRequest={null}
          sharedHistory={[]}
          sharedSession={sharedSession}
          timezone="UTC"
        />
      </div>,
    )
    fireEvent.click(screen.getByRole("button", { name: "Leave room" }))
    const sheet = await screen.findByRole("dialog", {
      name: "Leave Focus room?",
    })
    expect(sheet).toHaveTextContent("43m is saved to today")
    expect(onLeave).not.toHaveBeenCalled()
    fireEvent.click(within(sheet).getByRole("button", { name: "Leave room" }))
    expect(onLeave).toHaveBeenCalledOnce()
    expect(screen.getByRole("status")).toHaveTextContent(
      "Left room. 43m saved to today.",
    )
  })

  it("lets the host end the room for everyone and hides End room from non-hosts", async () => {
    const onRoomEnded = vi.fn()
    const { rerender } = render(
      <div id="app-device-viewport">
        <GroupStudyPanel
          hasActiveTimer
          nowMs={Date.parse("2026-09-09T10:43:00.000Z")}
          onLeave={vi.fn()}
          onRoomEnded={onRoomEnded}
          pendingJoinRequest={null}
          sharedHistory={[]}
          sharedSession={sharedSession}
          timezone="UTC"
        />
      </div>,
    )

    fireEvent.click(screen.getByRole("button", { name: "End room" }))
    const sheet = await screen.findByRole("dialog", {
      name: "End Focus room?",
    })
    expect(sheet).toHaveTextContent("The room closes for everyone.")
    await act(async () => {
      fireEvent.click(within(sheet).getByRole("button", { name: "End room" }))
    })
    expect(actions.endGroupStudySessionAction).toHaveBeenCalledWith({
      roomId: sharedSession.id,
    })
    expect(onRoomEnded).toHaveBeenCalledOnce()
    expect(screen.getByRole("status")).toHaveTextContent(
      "Room ended for everyone. 43m saved to today.",
    )

    rerender(
      <div id="app-device-viewport">
        <GroupStudyPanel
          hasActiveTimer
          nowMs={Date.parse("2026-09-09T10:43:00.000Z")}
          onLeave={vi.fn()}
          pendingJoinRequest={null}
          sharedHistory={[]}
          sharedSession={{ ...sharedSession, isHost: false }}
          timezone="UTC"
        />
      </div>,
    )
    expect(screen.queryByRole("button", { name: "End room" })).toBeNull()
  })

  it("gives the host a person's options from the bottom", async () => {
    render(
      <div id="app-device-viewport">
        <GroupStudyPanel
          hasActiveTimer
          nowMs={Date.parse("2026-09-09T10:01:00.000Z")}
          pendingJoinRequest={null}
          sharedHistory={[]}
          sharedSession={sharedSession}
          timezone="UTC"
        />
      </div>,
    )
    expect(
      screen.queryByRole("button", { name: "Options for Test User" }),
    ).toBeNull()
    fireEvent.click(
      screen.getByRole("button", { name: "Options for Asha Kumar" }),
    )
    const sheet = await screen.findByRole("dialog", { name: "Asha Kumar" })
    await act(async () => {
      fireEvent.click(
        within(sheet).getByRole("button", { name: /^Remove from room/u }),
      )
    })
    expect(actions.moderateGroupStudyParticipantAction).toHaveBeenCalledWith({
      action: "removed",
      participantId: "01991f54-a6d7-7000-8000-000000000005",
      roomId: sharedSession.id,
    })
  })
})
