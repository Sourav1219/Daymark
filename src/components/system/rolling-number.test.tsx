import { render } from "@testing-library/react"
import { afterEach, expect, it, vi } from "vitest"
import { RollingNumber } from "./rolling-number"

const original = Object.getOwnPropertyDescriptor(Element.prototype, "animate")

afterEach(() => {
  if (original) Object.defineProperty(Element.prototype, "animate", original)
  else Reflect.deleteProperty(Element.prototype, "animate")
  vi.unstubAllGlobals()
})

it("rolls changed places, cancels interrupted rolls and exposes only the current value", () => {
  const cancel = vi.fn()
  const animate = vi.fn(() => ({ cancel }))
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  })
  const { container, rerender } = render(<RollingNumber value={98} />)
  expect(animate).not.toHaveBeenCalled()
  rerender(<RollingNumber value={99} />)
  expect(animate).toHaveBeenCalledOnce()
  rerender(<RollingNumber value={100} />)
  expect(cancel).toHaveBeenCalledOnce()
  expect(animate).toHaveBeenCalledTimes(4)
  expect(container.textContent).toBe("100")
  rerender(<RollingNumber value={0} />)
  expect(animate).toHaveBeenCalledTimes(5)
  expect(container.textContent).toBe("0")
})

it("updates without rolling when reduced motion is requested", () => {
  vi.stubGlobal("matchMedia", () => ({ matches: true }))
  const animate = vi.fn()
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    value: animate,
  })
  const { container, rerender } = render(<RollingNumber value={2} />)
  rerender(<RollingNumber value={1} />)
  expect(animate).not.toHaveBeenCalled()
  expect(container.textContent).toBe("1")
})
