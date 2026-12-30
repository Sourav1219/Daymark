import { render } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { TimezoneLink } from "./timezone-link"

const replace = vi.hoisted(() => vi.fn())
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace }) }))

afterEach(() => {
  window.history.replaceState(null, "", "/")
  replace.mockReset()
})

it("forwards the original time zone bookmark to the dedicated page", () => {
  window.history.replaceState(null, "", "/settings#settings-timezone")
  render(<TimezoneLink />)
  expect(replace).toHaveBeenCalledWith("/profile/timezone")
})

it("opens the notifications sheet for old browser notification links", () => {
  window.history.replaceState(null, "", "/settings#push-notifications-heading")
  render(<TimezoneLink />)
  expect(replace).toHaveBeenCalledWith("/profile/notifications")
})
it.each(["", "#offline-access", "#task-reminders"])(
  "keeps the existing settings destination %s",
  (hash) => {
    window.history.replaceState(null, "", "/settings" + hash)
    render(<TimezoneLink />)
    expect(replace).not.toHaveBeenCalled()
  },
)
