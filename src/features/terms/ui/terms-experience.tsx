"use client"

import type { Route } from "next"

import "@/app/styles/privacy-centre.css"
import { useState } from "react"
import { termsEffectiveDate } from "@/features/authentication/domain/registration-acceptance"
import {
  ArrowLeft,
  Ban,
  Check,
  CheckCircle2,
  Copy,
  ChevronDown,
  Mail,
  ShieldCheck,
  UserCheck,
} from "lucide-react"

import { BackButton } from "@/components/ui/back-button"
import { useLegalBackHref } from "@/components/legal/legal-shell-context"

type ClauseCategory = "all" | "basics" | "content" | "legal"

type TermClause = {
  category: "basics" | "content" | "legal"
  content: React.ReactNode
  id: string
  number: string
  title: string
}

const termsClauses: TermClause[] = [
  {
    category: "basics",
    content: (
      <p>
        These Terms of Service are an agreement between you and Sourav Verma, an
        individual based in Jammu and Kashmir, India, who operates Traketo. By
        creating an account or using Traketo, you agree to these terms and the
        Privacy Policy. If you do not agree, do not use the service.
      </p>
    ),
    id: "clause-1",
    number: "01",
    title: "Agreement and operator",
  },
  {
    category: "basics",
    content: (
      <p>
        You must be at least 18 years old and legally capable of entering into
        this agreement. Traketo is a general productivity service; the age rule
        is used to avoid collecting children’s data without the additional
        permissions and safeguards required for minors.
      </p>
    ),
    id: "clause-2",
    number: "02",
    title: "Eligibility",
  },
  {
    category: "basics",
    content: (
      <p>
        You must provide accurate information, safeguard your credentials, and
        notify us if you suspect unauthorized access. You are responsible for
        activity performed through your account. You may use Google sign-in or
        email-based authentication where available.
      </p>
    ),
    id: "clause-3",
    number: "03",
    title: "Your account",
  },
  {
    category: "basics",
    content: (
      <>
        <p>
          Traketo provides tools for managing tasks, focus timers, reminders,
          progression, offline work, attachments, and shared-study sessions.
          Features may change as the service develops. We grant you a limited,
          personal, non-exclusive, non-transferable, revocable right to use the
          service in accordance with these terms.
        </p>
        <p>
          Traketo is a productivity aid, not professional, medical, financial,
          or legal advice. You remain responsible for your plans, deadlines, and
          decisions.
        </p>
      </>
    ),
    id: "clause-4",
    number: "04",
    title: "The service",
  },
  {
    category: "content",
    content: (
      <>
        <p>
          You retain ownership of tasks, files, and other content you submit.
          You give us a limited permission to host, process, copy, transmit, and
          display that content only as reasonably needed to operate, secure, and
          improve the service or comply with law.
        </p>
        <p>
          When you join a shared-study room, you authorize Traketo to show other
          participants the limited profile and session information required for
          that feature. Do not upload or share content you do not have the right
          to use.
        </p>
      </>
    ),
    id: "clause-5",
    number: "05",
    title: "Your content",
  },
  {
    category: "content",
    content: (
      <>
        <p>You must not engage in any of the following activities:</p>
        <ul className="terms-prohibit-list">
          <li>
            <span className="terms-prohibit-icon">
              <Ban aria-hidden="true" />
            </span>
            <span>
              Use Traketo for unlawful, fraudulent, abusive, or harmful
              activity;
            </span>
          </li>
          <li>
            <span className="terms-prohibit-icon">
              <Ban aria-hidden="true" />
            </span>
            <span>Harass others or distribute malware or illegal content;</span>
          </li>
          <li>
            <span className="terms-prohibit-icon">
              <Ban aria-hidden="true" />
            </span>
            <span>
              Probe, disrupt, overload, or bypass service security or access
              controls;
            </span>
          </li>
          <li>
            <span className="terms-prohibit-icon">
              <Ban aria-hidden="true" />
            </span>
            <span>
              Access another person’s account or data without authorization;
            </span>
          </li>
          <li>
            <span className="terms-prohibit-icon">
              <Ban aria-hidden="true" />
            </span>
            <span>
              Scrape or automate access in a way that burdens the service; or
            </span>
          </li>
          <li>
            <span className="terms-prohibit-icon">
              <Ban aria-hidden="true" />
            </span>
            <span>
              Reverse engineer the service except where applicable law permits
              it.
            </span>
          </li>
        </ul>
      </>
    ),
    id: "clause-6",
    number: "06",
    title: "Acceptable use",
  },
  {
    category: "content",
    content: (
      <p>
        Treat other participants respectfully and share only information you are
        comfortable making visible in the relevant room or workspace. You are
        responsible for attachments you upload and for ensuring they are lawful,
        safe, and free of malicious code. We may remove content or restrict
        access when reasonably necessary for security or compliance.
      </p>
    ),
    id: "clause-7",
    number: "07",
    title: "Shared features and attachments",
  },
  {
    category: "legal",
    content: (
      <p>
        Traketo relies on third-party infrastructure and may offer integrations
        such as Google authentication. Those services may have their own terms
        and privacy practices. We are not responsible for third-party services
        that are outside our control.
      </p>
    ),
    id: "clause-8",
    number: "08",
    title: "Third-party services",
  },
  {
    category: "legal",
    content: (
      <>
        <p>
          We aim to keep Traketo reliable, but the service is provided on an “as
          available” basis. Maintenance, network problems, third-party failures,
          software defects, or events outside our control may cause interruption
          or data-sync delays. Offline or queued changes can occasionally
          conflict with newer server data. Keep independent copies of
          information you cannot afford to lose.
        </p>
        <p>
          We may add, modify, suspend, or discontinue features. If paid features
          are introduced, their pricing and any additional terms will be shown
          before you purchase them.
        </p>
      </>
    ),
    id: "clause-9",
    number: "09",
    title: "Availability and changes",
  },
  {
    category: "legal",
    content: (
      <p>
        You may stop using Traketo and delete your account at any time. We may
        suspend or terminate access when you materially breach these terms,
        create a security or legal risk, abuse the service, or when continued
        operation is no longer reasonably possible. Where appropriate, we will
        try to provide notice and an opportunity to export your data.
      </p>
    ),
    id: "clause-10",
    number: "10",
    title: "Suspension and termination",
  },
  {
    category: "legal",
    content: (
      <>
        <p>
          To the maximum extent permitted by law, Traketo is provided without
          warranties of uninterrupted availability, error-free operation,
          fitness for a particular purpose, or preservation of every item of
          data. Nothing in these terms excludes rights or liability that cannot
          legally be excluded.
        </p>
        <p>
          To the maximum extent permitted by law, the operator will not be
          liable for indirect, incidental, special, consequential, or punitive
          losses, or for lost data, profits, opportunities, or goodwill arising
          from your use of or inability to use Traketo.
        </p>
      </>
    ),
    id: "clause-11",
    number: "11",
    title: "Disclaimers and liability",
  },
  {
    category: "legal",
    content: (
      <p>
        These terms are governed by the laws of India. Subject to any consumer
        rights or mandatory dispute forum that applies to you, courts with
        jurisdiction in Jammu and Kashmir, India will have jurisdiction over
        disputes relating to these terms or Traketo. Please contact us first so
        we can try to resolve concerns informally.
      </p>
    ),
    id: "clause-12",
    number: "12",
    title: "Governing law and disputes",
  },
  {
    category: "legal",
    content: (
      <p>
        We may update these terms as Traketo changes. We will post the updated
        terms here, change the effective date, and provide additional notice for
        material changes. If one provision is unenforceable, the remaining
        provisions continue to apply. A failure to enforce a provision is not a
        waiver of it. You may not transfer this agreement without our consent.
      </p>
    ),
    id: "clause-13",
    number: "13",
    title: "Changes and general terms",
  },
]

const filterOptions: { id: ClauseCategory; label: string }[] = [
  { id: "all", label: "All" },
  { id: "basics", label: "Basics & Account" },
  { id: "content", label: "Content & Conduct" },
  { id: "legal", label: "Legal & Liability" },
]

export function TermsExperience({ loading = false }: { loading?: boolean }) {
  const backHref = useLegalBackHref()
  const [activeCategory, setActiveCategory] = useState<ClauseCategory>("all")
  const [copied, setCopied] = useState(false)
  const [expanded, setExpanded] = useState(() => new Set([termsClauses[0]!.id]))

  const displayedClauses =
    activeCategory === "all"
      ? termsClauses
      : termsClauses.filter((clause) => clause.category === activeCategory)
  const allOpen = displayedClauses.every(({ id }) => expanded.has(id))

  function toggleClause(id: string) {
    setExpanded((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText("privacy@traketo.com")
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.location.href = "mailto:privacy@traketo.com"
    }
  }

  return (
    <div
      className={
        loading
          ? "app-stage privacy-centre-shell exact-route-loading privacy-loading"
          : "app-stage privacy-centre-shell"
      }
      role={loading ? "status" : undefined}
      aria-label={loading ? "Loading Terms of Service" : undefined}
    >
      <div
        className="device-frame privacy-centre-frame"
        id="app-device-viewport"
        inert={loading}
      >
        <main
          className="privacy-centre-page terms-page"
          id="main-content"
          tabIndex={0}
        >
          <header className="privacy-centre-nav-header">
            <BackButton
              aria-label="Back"
              className="privacy-centre-back-btn"
              fallbackHref={backHref as Route}
            >
              <ArrowLeft aria-hidden="true" />
            </BackButton>
            <h1>Terms of Service</h1>
          </header>

          <div
            aria-label="Filter agreement clauses"
            className="terms-filter-strip"
            role="group"
          >
            {filterOptions.map(({ id, label }) => {
              const count =
                id === "all"
                  ? termsClauses.length
                  : termsClauses.filter((clause) => clause.category === id)
                      .length
              return (
                <button
                  type="button"
                  key={id}
                  aria-pressed={activeCategory === id}
                  onClick={() => setActiveCategory(id)}
                >
                  {label} ({count})
                </button>
              )
            })}
          </div>

          <section
            aria-label="Core agreement principles"
            className="terms-pillars-banner"
          >
            <span>
              <UserCheck aria-hidden="true" size={18} />
              You own your work
            </span>
            <span>
              <ShieldCheck aria-hidden="true" size={18} />
              Fair &amp; safe conduct
            </span>
            <span>
              <CheckCircle2 aria-hidden="true" size={18} />
              Zero lock-in
            </span>
          </section>

          <div className="policy-toolbar">
            <div>
              <strong>Clauses ({displayedClauses.length})</strong>
              <small>Effective {termsEffectiveDate}</small>
            </div>
            <button
              type="button"
              onClick={() =>
                setExpanded((previous) => {
                  const next = new Set(previous)
                  for (const { id } of displayedClauses) {
                    if (allOpen) next.delete(id)
                    else next.add(id)
                  }
                  return next
                })
              }
            >
              {allOpen ? "Collapse all" : "Expand all"}
            </button>
          </div>
          <section
            key={activeCategory}
            aria-label="Terms of service clauses"
            className="policy-list"
          >
            {displayedClauses.map((clause) => (
              <details
                key={clause.id}
                open={expanded.has(clause.id)}
                className="terms-clause-card privacy-accordion-card"
              >
                <summary
                  className="policy-summary"
                  onClick={(event) => {
                    event.preventDefault()
                    toggleClause(clause.id)
                  }}
                >
                  <span aria-hidden="true">{clause.number}</span>
                  <h2>{clause.title}</h2>
                  <ChevronDown aria-hidden="true" size={17} />
                </summary>
                <div className="policy-body">{clause.content}</div>
              </details>
            ))}
          </section>
          <aside aria-label="Legal inquiries" className="terms-support-card">
            <strong>Legal questions and notices</strong>
            <div>
              <a href="mailto:privacy@traketo.com">
                <Mail size={16} aria-hidden="true" />
                privacy@traketo.com
              </a>
              <button onClick={handleCopyEmail} type="button">
                {copied ? (
                  <Check size={15} aria-hidden="true" />
                ) : (
                  <Copy size={15} aria-hidden="true" />
                )}
                {copied ? "Copied" : "Copy email"}
              </button>
            </div>
          </aside>
        </main>
      </div>
    </div>
  )
}
