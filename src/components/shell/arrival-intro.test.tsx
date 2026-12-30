import { act, fireEvent, render, screen } from "@testing-library/react"
import { StrictMode } from "react"
import { afterEach, expect, it, vi } from "vitest"
import { markArrival } from "@/features/authentication/client/arrival-signal"
import { ArrivalIntro } from "./arrival-intro"

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(location.search),
}))

const intro = (
  <StrictMode>
    <ArrivalIntro timezone="Asia/Kolkata" userName="Sourav Verma" />
  </StrictMode>
)

afterEach(() => {
  vi.useRealTimers()
  sessionStorage.clear()
  history.replaceState(null, "", "/")
})

it("ignores an abandoned attempt and a normal page load", () => {
  markArrival("signin", "/today")
  history.replaceState(null, "", "/today")
  render(intro)
  expect(screen.queryByRole("status")).toBeNull()
})

it("consumes the signup return before a reload and keeps the destination", () => {
  const destination = markArrival("signup", "/today?task=123#focus")
  history.replaceState(null, "", destination)
  const view = render(intro)
  expect(screen.getByRole("status")).toHaveTextContent(
    "Welcome to Traketo, Sourav",
  )
  expect(location.search + location.hash).toBe("?task=123#focus")
  view.unmount()
  history.replaceState(null, "", destination)
  render(intro)
  expect(screen.queryByRole("status")).toBeNull()
})

it("uses workspace time and dismisses after 1.5 seconds", () => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date("2026-12-13T13:00:00Z"))
  history.replaceState(null, "", markArrival("signin", "/today"))
  render(intro)
  expect(screen.getByRole("status")).toHaveTextContent("Good evening, Sourav")
  act(() => vi.advanceTimersByTime(1500))
  expect(screen.queryByRole("status")).toBeNull()
})

it("can be skipped with Escape", () => {
  history.replaceState(null, "", markArrival("signup", "/today"))
  render(intro)
  fireEvent.keyDown(window, { key: "Escape" })
  expect(screen.queryByRole("status")).toBeNull()
})
