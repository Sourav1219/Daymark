// @vitest-environment node
import { it, expect, vi } from "vitest"
const send = vi.hoisted(() => vi.fn())
vi.mock("resend", () => ({
  Resend: class {
    emails = { send }
  },
}))
import { ResendReminderDeliveryProvider } from "./resend-reminder-provider"

it("bounds a stalled email request and reuses the provider key on retry", async () => {
  vi.useFakeTimers()
  try {
    const provider = new ResendReminderDeliveryProvider(
      "fake",
      "noreply@example.test",
      "https://example.test",
    )
    const input = {
      recipientEmail: "person@example.test",
      idempotencyKey: "test-key",
    }
    send
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce({ data: { id: "test-message" } })
    const first = expect(provider.send(input)).rejects.toMatchObject({
      code: "OPERATION_TIMEOUT",
    })
    await vi.advanceTimersByTimeAsync(10000)
    await first
    await expect(provider.send(input)).resolves.toEqual({
      providerMessageId: "test-message",
    })
    expect(
      send.mock.calls.map(([, options]) => options.idempotencyKey),
    ).toEqual(["test-key", "test-key"])
  } finally {
    vi.useRealTimers()
  }
})
