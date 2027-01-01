import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { beforeEach, describe, expect, it, vi } from "vitest"

import { PrivacyExperience, type PrivacyCentreUser } from "./privacy-experience"

const backHrefState = vi.hoisted(() => ({ href: "/profile" }))
const toastMocks = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
}))

vi.mock("sonner", () => ({ toast: toastMocks }))

vi.mock("@/components/legal/legal-shell-context", () => ({
  useLegalBackHref: () => backHrefState.href,
}))

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn() }),
}))

vi.mock("@/features/privacy/application/cookie-consent-actions", () => ({
  saveCookieConsentAction: vi.fn().mockResolvedValue({ ok: true }),
}))

vi.mock("@/features/privacy/application/privacy-request-actions", () => ({
  submitPrivacyRequestAction: vi.fn(
    (_previousState: unknown, formData: FormData) =>
      Promise.resolve({
        data: {
          request: {
            createdAt: "2026-09-11T00:00:00.000Z",
            details: String(formData.get("details")),
            id: "request-1",
            status: "submitted",
            ticketNumber: "PR-2026-TEST0001",
            type: "Access & Summary",
          },
        },
        ok: true,
      }),
  ),
}))

const mockUser: PrivacyCentreUser = {
  createdAt: "2026-08-01T10:00:00.000Z",
  email: "testuser@example.com",
  emailVerified: true,
  hasPassword: true,
  id: "user-1234-uuid",
  name: "Test User",
  timezone: "Asia/Kolkata",
  workspaceName: "Personal Space",
}

describe("PrivacyExperience (Unified Privacy & Data Centre)", () => {
  let writeTextMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    writeTextMock = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: {
        writeText: writeTextMock,
      },
    })
  })

  it("renders the merged title and core privacy guarantees", () => {
    render(<PrivacyExperience user={mockUser} />)

    expect(
      screen.getByRole("heading", { level: 1, name: "Privacy & Data Centre" }),
    ).toBeVisible()
    expect(
      screen.getByRole("region", { name: "Core privacy promises" }),
    ).toBeVisible()
    expect(screen.getByText("Zero data selling")).toBeVisible()
    expect(screen.getByText("Encrypted storage")).toBeVisible()
    expect(screen.getByText("Full data control")).toBeVisible()
    expect(screen.getByText("Zero ad cookies")).toBeVisible()
  })

  it("renders all 11 policy sections with section 1 open by default on the policy tab", () => {
    const { container } = render(<PrivacyExperience user={mockUser} />)

    const cards = container.querySelectorAll(".privacy-accordion-card")
    expect(cards).toHaveLength(11)

    // Section 1 should be open initially
    expect(cards[0]).toHaveAttribute("open")
    expect(screen.getByText("Who operates Traketo")).toBeVisible()
    expect(
      screen.getByText(
        /Traketo is operated by Sourav Verma, an individual based in Jammu and Kashmir, India/i,
      ),
    ).toBeVisible()

    // Section 2 should not be open initially
    expect(cards[1]).not.toHaveAttribute("open")
  })

  it("links to the canonical Data Inventory and displays its lawful bases", () => {
    render(<PrivacyExperience initialTab="inventory" user={mockUser} />)

    const inventoryTab = screen.getByRole("link", {
      name: /data inventory/i,
    })
    expect(screen.queryByText("Active & Regulated")).not.toBeInTheDocument()
    expect(inventoryTab).toHaveAttribute("href", "/privacy/inventory")
    expect(inventoryTab).toHaveAttribute("aria-current", "page")

    expect(
      screen.getByRole("heading", { level: 1, name: "Data inventory" }),
    ).toBeVisible()
    expect(screen.getByText(/1. Identity & Account Credentials/i)).toBeVisible()
    expect(
      screen.getByText(/2. Habits, Quests & Progression Data/i),
    ).toBeVisible()
    expect(screen.getByText(/3. Shared Study & Collaboration/i)).toBeVisible()
    expect(
      screen.getByText(/4. Device, Telemetry & Offline Cache/i),
    ).toBeVisible()
    expect(screen.getByText(/5. Security & Audit Logs/i)).toBeVisible()

    // Lawful bases
    expect(
      screen.getAllByText(/Contractual Necessity/i).length,
    ).toBeGreaterThan(0)
    expect(screen.getAllByText(/Explicit Consent/i).length).toBeGreaterThan(0)
    expect(screen.getAllByText(/Legitimate Interest/i).length).toBeGreaterThan(
      0,
    )
  })

  it("shows the points guide inside the progression data section", async () => {
    const user = userEvent.setup()
    render(<PrivacyExperience initialTab="inventory" user={mockUser} />)
    expect(screen.getByText("How points work")).not.toBeVisible()
    await user.click(screen.getByText(/Habits, Quests & Progression Data/i))
    expect(screen.getByText("How points work")).toBeVisible()
    expect(screen.getByText(/50% of the next 200/)).toBeVisible()
  })

  it("links to the canonical Consent page and lists the consents recorded for the account", () => {
    render(
      <PrivacyExperience
        consentRecords={[
          {
            givenAt: "28 Aug 2026, 09:15 UTC",
            id: "terms",
            item: "Terms of Service",
            version: "2026-08-28",
          },
        ]}
        initialTab="consent"
        user={mockUser}
      />,
    )

    expect(
      screen.getByRole("link", { name: /consent & record/i }),
    ).toHaveAttribute("href", "/privacy/consent")

    expect(
      screen.getByRole("heading", { level: 1, name: "Consent & records" }),
    ).toBeVisible()
    expect(screen.getByText(/Your Consent Record/i)).toBeVisible()
    expect(screen.getByText("Terms of Service")).toBeVisible()
    expect(screen.getByText("28 Aug 2026, 09:15 UTC")).toBeVisible()

    // Hub callout should point to profile settings
    expect(
      screen.getByRole("button", { name: /cookie preferences/i }),
    ).toBeVisible()
    expect(
      screen.getByRole("link", { name: /account settings/i }),
    ).toHaveAttribute("href", "/profile/data")

    // No invented ledger entries or live toggle cards live here
    expect(screen.queryByText(/LEDGER-2026/i)).not.toBeInTheDocument()
    expect(
      screen.queryByLabelText(/toggle optional preferences storage/i),
    ).not.toBeInTheDocument()
  })

  it("explains when no consent record is stored", () => {
    render(<PrivacyExperience initialTab="consent" user={mockUser} />)

    expect(screen.getByText(/No sign-up acceptance is recorded/i)).toBeVisible()
  })

  it("has no Digital Nominee tab", () => {
    render(<PrivacyExperience user={mockUser} />)

    expect(
      screen.queryByRole("link", { name: /digital nominee/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /digital nominee/i }),
    ).not.toBeInTheDocument()
    expect(screen.queryByText("Ananya Sharma")).not.toBeInTheDocument()
  })

  it("links to the canonical Rights Desk and displays request tracking", () => {
    render(
      <PrivacyExperience
        initialRequests={[
          {
            createdAt: "2026-08-28T14:30:00.000Z",
            details:
              "Request for personal data audit under DPDP Act Section 11.",
            id: "req-1",
            status: "completed",
            ticketNumber: "PR-2026-7821",
            type: "Data Access Audit",
          },
        ]}
        initialTab="rights"
        user={mockUser}
      />,
    )

    const rightsTab = screen.getByRole("link", { name: /rights desk/i })
    expect(rightsTab).toHaveAttribute("href", "/privacy/rights")

    expect(
      screen.getByRole("heading", { level: 1, name: "Privacy requests" }),
    ).toBeVisible()
    expect(screen.getByRole("button", { name: "Submit request" })).toBeVisible()
    expect(screen.getByText(/PR-2026-7821/i)).toBeVisible()
  })

  it("keeps all five inventory summaries accessible and opens the selected details", async () => {
    const user = userEvent.setup()
    const { container } = render(
      <PrivacyExperience initialTab="inventory" isSubpage />,
    )
    const summaries = container.querySelectorAll("summary")
    expect(summaries).toHaveLength(5)
    await user.click(summaries[0]!)
    expect(screen.getByText(/password hash, session tokens/i)).toBeVisible()
    expect(container.querySelectorAll("details[open]")).toHaveLength(1)
  })

  it("shows the selected request reference and requires guest contact details", async () => {
    const user = userEvent.setup()
    render(
      <PrivacyExperience initialTab="rights" initialRequestType="correction" />,
    )
    const type = screen.getByRole("combobox")
    expect(type).toHaveValue("correction")
    expect(screen.getAllByRole("option")).toHaveLength(6)
    await user.selectOptions(type, "erasure")
    expect(type).toHaveAccessibleDescription("GDPR Art. 17 / DPDP Sec. 12")
    const submit = screen.getByRole("button", { name: "Submit request" })
    await user.type(
      screen.getByLabelText("Request details"),
      "Please remove my data",
    )
    expect(submit).toBeDisabled()
    await user.type(screen.getByLabelText("Reply email"), "user@example.com")
    expect(submit).toBeEnabled()
    await user.clear(screen.getByLabelText("Request details"))
    expect(submit).toBeDisabled()
  })

  it("submits a new privacy request and adds it to the tracking list", async () => {
    const user = userEvent.setup()
    render(<PrivacyExperience initialTab="rights" user={mockUser} />)

    const replyEmail = screen.getByLabelText("Reply email")
    expect(replyEmail).toHaveValue(mockUser.email)
    expect(replyEmail).toHaveAttribute("readonly")
    expect(replyEmail).not.toHaveAttribute("name")
    const textarea = screen.getByLabelText("Request details")
    await user.type(textarea, "Please provide complete logs of my activity.")

    const submitBtn = screen.getByRole("button", {
      name: /submit request/i,
    })
    await user.click(submitBtn)

    // Should see new request with details
    expect(
      await screen.findByText("Please provide complete logs of my activity."),
    ).toBeVisible()
  })

  it("does not render Export & Erasure in privacy tabs (moved to profile security & data)", () => {
    render(<PrivacyExperience user={mockUser} />)

    expect(
      screen.queryByRole("link", { name: /export & erasure/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByRole("button", { name: /export & erasure/i }),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(/Download My Data Archive/i),
    ).not.toBeInTheDocument()
    expect(
      screen.queryByText(/Danger Zone: Permanent Account Erasure/i),
    ).not.toBeInTheDocument()
  })

  it("copies the privacy email to clipboard when clicking copy in footer", async () => {
    render(<PrivacyExperience user={mockUser} />)

    const copyBtn = screen.getByRole("button", {
      name: /privacy@traketo\.com/i,
    })
    copyBtn.click()

    expect(writeTextMock).toHaveBeenCalledWith("privacy@traketo.com")
  })

  it("renders back button with the resolved back href", () => {
    render(<PrivacyExperience user={mockUser} />)

    const backButton = screen.getByLabelText("Back")
    expect(backButton).toBeVisible()
    expect(backButton).toHaveAttribute("href", "/profile")
  })

  it("renders distinct descriptive H1 headings when isSubpage is true", () => {
    const { unmount } = render(
      <PrivacyExperience initialTab="policy" isSubpage user={mockUser} />,
    )
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Privacy policy",
      }),
    ).toBeVisible()
    unmount()

    render(
      <PrivacyExperience initialTab="inventory" isSubpage user={mockUser} />,
    )
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Data inventory",
      }),
    ).toBeVisible()
  })
})
