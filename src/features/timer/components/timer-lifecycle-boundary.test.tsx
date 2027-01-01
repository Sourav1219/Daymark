import { render, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  cancelTimerNotification: vi.fn(),
  refresh: vi.fn(),
  resumeSuspendedTimerAction: vi.fn(),
  scheduleTimerNotification: vi.fn(),
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mocks.refresh }),
}))

vi.mock("@/features/timer/application/actions", () => ({
  resumeSuspendedTimerAction: mocks.resumeSuspendedTimerAction,
}))

vi.mock("@/lib/platform/platform-bridge", () => ({
  cancelTimerNotification: mocks.cancelTimerNotification,
  scheduleTimerNotification: mocks.scheduleTimerNotification,
}))

import {
  activeTimerStorageKey,
  suspendedTimerStorageKey,
  TimerLifecycleBoundary,
} from "@/features/timer/components/timer-lifecycle-boundary"

const sessionId = "a8fdce72-19a7-4544-b863-50caa19373e7"

describe("TimerLifecycleBoundary", () => {
  beforeEach(() => {
    mocks.cancelTimerNotification.mockClear()
    mocks.refresh.mockReset()
    mocks.resumeSuspendedTimerAction.mockReset()
    mocks.scheduleTimerNotification.mockClear()
  })

  afterEach(() => {
    window.sessionStorage.clear()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("does not touch a timer when the tab merely becomes hidden", () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    window.sessionStorage.setItem(activeTimerStorageKey, sessionId)
    render(<TimerLifecycleBoundary />)

    document.dispatchEvent(new Event("visibilitychange"))

    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("pauses the running timer when the document exits", () => {
    const fetchMock = vi.fn(() => Promise.resolve(new Response(null)))
    vi.stubGlobal("fetch", fetchMock)
    window.sessionStorage.setItem(activeTimerStorageKey, sessionId)
    render(<TimerLifecycleBoundary />)

    window.dispatchEvent(new Event("pagehide"))

    expect(fetchMock).toHaveBeenCalledWith("/api/timer/suspend", {
      body: JSON.stringify({ sessionId }),
      credentials: "same-origin",
      headers: { "Content-Type": "text/plain;charset=UTF-8" },
      keepalive: true,
      method: "POST",
    })
    const marker = JSON.parse(
      window.sessionStorage.getItem(suspendedTimerStorageKey) ?? "{}",
    ) as { sessionId?: string }
    expect(marker.sessionId).toBe(sessionId)
    expect(mocks.cancelTimerNotification).toHaveBeenCalledOnce()
  })

  it("queues the pause with sendBeacon when the browser supports it", () => {
    const fetchMock = vi.fn()
    const sendBeacon = vi.fn(() => true)
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("navigator", { sendBeacon })
    window.sessionStorage.setItem(activeTimerStorageKey, sessionId)
    render(<TimerLifecycleBoundary />)

    window.dispatchEvent(new Event("pagehide"))

    expect(sendBeacon).toHaveBeenCalledWith(
      "/api/timer/suspend",
      JSON.stringify({ sessionId }),
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("uses keepalive once if the browser refuses the exit beacon", () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null))
    vi.stubGlobal("fetch", fetchMock)
    vi.stubGlobal("navigator", {
      sendBeacon: () => {
        throw new Error("Beacon unavailable")
      },
    })
    window.sessionStorage.setItem(activeTimerStorageKey, sessionId)
    render(<TimerLifecycleBoundary />)
    window.dispatchEvent(new Event("beforeunload"))
    window.dispatchEvent(new Event("pagehide"))
    expect(fetchMock).toHaveBeenCalledOnce()
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/timer/suspend",
      expect.objectContaining({ keepalive: true }),
    )
  })

  it("resumes the timer when the same tab reloads", async () => {
    const completionAt = Date.now() + 60_000
    mocks.resumeSuspendedTimerAction.mockResolvedValue({
      data: { outcome: "resumed", completionAt },
      ok: true,
    })
    window.sessionStorage.setItem(
      suspendedTimerStorageKey,
      JSON.stringify({ at: Date.now(), sessionId }),
    )

    render(<TimerLifecycleBoundary />)

    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
    expect(mocks.resumeSuspendedTimerAction).toHaveBeenCalledWith({
      sessionId,
    })
    expect(window.sessionStorage.getItem(suspendedTimerStorageKey)).toBeNull()
    expect(window.sessionStorage.getItem(activeTimerStorageKey)).toBe(sessionId)
    expect(mocks.scheduleTimerNotification).toHaveBeenCalledWith(
      expect.objectContaining({ targetTimestamp: completionAt }),
    )
  })

  it("leaves the timer paused when the tab returns long after leaving", () => {
    window.sessionStorage.setItem(
      suspendedTimerStorageKey,
      JSON.stringify({ at: Date.now() - 5 * 60_000, sessionId }),
    )

    render(<TimerLifecycleBoundary />)

    expect(mocks.resumeSuspendedTimerAction).not.toHaveBeenCalled()
    expect(window.sessionStorage.getItem(suspendedTimerStorageKey)).toBeNull()
  })

  it("retries once when the exit pause lands after the reload", async () => {
    mocks.resumeSuspendedTimerAction
      .mockResolvedValueOnce({ data: { outcome: "running" }, ok: true })
      .mockResolvedValueOnce({
        data: { outcome: "resumed", completionAt: null },
        ok: true,
      })
    window.sessionStorage.setItem(
      suspendedTimerStorageKey,
      JSON.stringify({ at: Date.now(), sessionId }),
    )

    render(<TimerLifecycleBoundary />)

    await waitFor(
      () => expect(mocks.resumeSuspendedTimerAction).toHaveBeenCalledTimes(2),
      { timeout: 3_000 },
    )
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalled())
  })
})
