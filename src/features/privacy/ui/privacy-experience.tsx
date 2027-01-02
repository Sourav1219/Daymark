"use client"

import type { Route } from "next"

import { useActionState, useCallback, useState } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  Ban,
  Check,
  ChevronDown,
  Clock,
  Cookie,
  Copy,
  Database,
  ChevronRight,
  FileCheck,
  FileText,
  HardDrive,
  Layers,
  Lock,
  Mail,
  Pencil,
  Send,
  Sliders,
  SlidersHorizontal,
  User,
  UserCheck,
} from "lucide-react"
import { toast } from "sonner"

import { privacyEffectiveDate } from "@/features/authentication/domain/registration-acceptance"
import { BackButton } from "@/components/ui/back-button"
import {
  type PrivacyRequestActionState,
  submitPrivacyRequestAction,
} from "@/features/privacy/application/privacy-request-actions"
import { useCookieConsent } from "@/features/privacy/ui/cookie-consent-provider"
import {
  privacyRequestTypes,
  type PrivacyRequestType,
  type PrivacyRequestView,
} from "@/features/privacy/domain/privacy-request"
import { useLegalBackHref } from "@/components/legal/legal-shell-context"

export type CentreTab = "policy" | "inventory" | "consent" | "rights"

/** One consent the account holder actually gave, read from their account. */
export type ConsentRecordView = Readonly<{
  givenAt: string
  id: string
  item: string
  version: string
}>

export type PrivacyCentreUser = Readonly<{
  createdAt: string
  email: string
  emailVerified: boolean
  hasPassword?: boolean | undefined
  id: string
  name: string
  timezone?: string | undefined
  workspaceName?: string | undefined
}>

type PolicySectionData = {
  content: React.ReactNode
  id: string
  number: string
  title: string
}

const policySections: PolicySectionData[] = [
  {
    content: (
      <>
        <p>
          Traketo is operated by Sourav Verma, an individual based in Jammu and
          Kashmir, India. In this policy, “Traketo”, “we”, “us”, and “our” refer
          to that service and its operator.
        </p>
        <p>
          Privacy questions and data requests can be sent to{" "}
          <a href="mailto:privacy@traketo.com">privacy@traketo.com</a>.
        </p>
      </>
    ),
    id: "section-1",
    number: "01",
    title: "Who operates Traketo",
  },
  {
    content: (
      <ul>
        <li>
          <strong>Account information:</strong> your name, email address,
          authentication credentials, verification status, and basic profile
          details. Passwords are stored as secure hashes, not as readable text.
        </li>
        <li>
          <strong>Google sign-in information:</strong> if you choose Google, we
          receive the account identifier and basic profile information that
          Google makes available for authentication.
        </li>
        <li>
          <strong>Content you create:</strong> tasks, labels, gates, workspace
          information, progression data, timers, reminders, settings, and files
          you choose to attach.
        </li>
        <li>
          <strong>Shared-study information:</strong> room membership, join
          requests, display information, timer state, and activity needed to
          operate a shared session.
        </li>
        <li>
          <strong>Device and service information:</strong> session cookies, IP
          address, browser or user-agent information, push-subscription details,
          and limited operational and security logs.
        </li>
      </ul>
    ),
    id: "section-2",
    number: "02",
    title: "Information we collect",
  },
  {
    content: (
      <>
        <p>We use personal data to:</p>
        <ul>
          <li>create and secure your account and keep you signed in;</li>
          <li>
            provide tasks, timers, reminders, offline access, and shared study;
          </li>
          <li>send verification codes, reminders, and service messages;</li>
          <li>
            sync your changes, prevent abuse, and diagnose service failures;
          </li>
          <li>respond to support, privacy, and security requests; and</li>
          <li>meet legal obligations and enforce our Terms of Service.</li>
        </ul>
        <p>
          We do not sell personal data or use it for third-party advertising.
        </p>
      </>
    ),
    id: "section-3",
    number: "03",
    title: "How we use information",
  },
  {
    content: (
      <>
        <p>
          Traketo separates storage that is essential to provide the service
          from optional preference storage. We do not use advertising,
          behavioral-tracking, or analytics cookies.
        </p>
        <ul>
          <li>
            <strong>Authentication and security:</strong> a first-party session
            cookie keeps you securely signed in and protects private routes. It
            is essential to the account service and normally expires after seven
            days.
          </li>
          <li>
            <strong>Consent preference:</strong> a first-party cookie remembers
            whether you selected essential storage only or allowed preferences.
            It expires after 180 days so Traketo does not ask on every visit.
          </li>
          <li>
            <strong>Optional interface preferences:</strong> if you allow
            optional preferences, this browser can remember your appearance
            setting, whether you’ve seen the intro, dismissed tips, and deadline
            alerts you’ve marked as read. Choosing “Essential only” removes
            these saved preferences from this browser.
          </li>
          <li>
            <strong>Requested in-session features:</strong> temporary session
            storage keeps track of an active timer while the browser tab is
            open.
          </li>
          <li>
            <strong>Encrypted offline data:</strong> offline task snapshots and
            queued changes use IndexedDB only as part of the separately opt-in
            offline feature. Your device passcode encrypts both. Snapshots
            expire after seven days. Queued changes stay until synced or
            cleared. To clear them from this device, go to Profile, open Data &
            consent, and select Offline storage.
          </li>
        </ul>
        <p>
          You may allow or withdraw optional preference storage at any time.
          Essential authentication storage remains active while you use a
          signed-in account.
        </p>
      </>
    ),
    id: "section-4",
    number: "04",
    title: "Cookies, local storage, and offline data",
  },
  {
    content: (
      <>
        <p>We share information only in limited circumstances:</p>
        <ul>
          <li>
            <strong>Service providers:</strong> infrastructure, database,
            transactional email, and hosting providers that process data on our
            instructions under strict confidentiality obligations.
          </li>
          <li>
            <strong>Other participants:</strong> when you join a shared study
            room, other participants see the name, avatar, and room state
            associated with that session.
          </li>
          <li>
            <strong>Legal and safety requirements:</strong> when reasonably
            necessary to comply with a valid legal obligation, protect someone’s
            safety, investigate fraud, or defend our legal rights.
          </li>
          <li>
            <strong>Business transfers:</strong> in connection with an
            acquisition, reorganization, or transfer of service assets, with
            appropriate commitments to maintain this policy.
          </li>
        </ul>
      </>
    ),
    id: "section-5",
    number: "05",
    title: "How information is shared",
  },
  {
    content: (
      <p>
        Traketo and its providers host and process data in the cloud. If
        information is transferred internationally, we ensure appropriate
        safeguards are applied in accordance with applicable data-protection
        laws.
      </p>
    ),
    id: "section-6",
    number: "06",
    title: "Where data is stored and international transfers",
  },
  {
    content: (
      <p>
        We keep personal data while your account is open or as needed to provide
        the service. When you delete your account, personal data is scheduled
        for removal or anonymization, except where retention is required for
        legal compliance, dispute resolution, or fraud prevention.
      </p>
    ),
    id: "section-7",
    number: "07",
    title: "How long information is kept",
  },
  {
    content: (
      <>
        <p>Depending on your location, you may have statutory rights to:</p>
        <ul>
          <li>access, review, and receive a copy of your personal data;</li>
          <li>correct inaccurate or incomplete information;</li>
          <li>request deletion of your personal data;</li>
          <li>object to or restrict certain processing activities; and</li>
          <li>withdraw consent you previously provided.</li>
        </ul>
        <p>
          You can update profile details or export and delete your data directly
          using the tabs in this Privacy &amp; Data Centre. You can also contact{" "}
          <a href="mailto:privacy@traketo.com">privacy@traketo.com</a>.
        </p>
      </>
    ),
    id: "section-8",
    number: "08",
    title: "Your choices and rights",
  },
  {
    content: (
      <p>
        We use technical and organizational measures designed to protect
        personal data against unauthorized access, loss, or alteration. These
        include transport encryption (HTTPS/TLS), hashed password storage, and
        access controls. No internet service can guarantee absolute security, so
        please use a unique, strong password.
      </p>
    ),
    id: "section-9",
    number: "09",
    title: "Security",
  },
  {
    content: (
      <p>
        Traketo is not directed to children under 18, and we do not knowingly
        collect personal data from children. If you believe a child has provided
        us with personal data, please contact{" "}
        <a href="mailto:privacy@traketo.com">privacy@traketo.com</a> so we can
        promptly investigate and remove it.
      </p>
    ),
    id: "section-10",
    number: "10",
    title: "Children",
  },
  {
    content: (
      <>
        <p>
          We may update this Privacy Policy from time to time. When changes are
          material, we will update the date above and post a notice within the
          service. Continued use of Traketo confirms your acceptance of the
          updated policy.
        </p>
        <p>
          If you have questions, please reach out to Sourav Verma at{" "}
          <a href="mailto:privacy@traketo.com">privacy@traketo.com</a>.
        </p>
      </>
    ),
    id: "section-11",
    number: "11",
    title: "Changes and contact",
  },
]

export const privacyTabs = [
  {
    id: "policy",
    icon: FileText,
    label: "Official Policy",
    title: "Privacy policy",
  },
  {
    id: "inventory",
    icon: Database,
    label: "Data Inventory",
    title: "Data inventory",
  },
  {
    id: "consent",
    icon: Sliders,
    label: "Consent & Record",
    title: "Consent & records",
  },
  {
    id: "rights",
    icon: FileCheck,
    label: "Rights Desk",
    title: "Privacy requests",
  },
] as const

const requestOptions: Record<
  PrivacyRequestType,
  { label: string; reference: string }
> = {
  access: { label: "Access my data", reference: "GDPR Art. 15 / DPDP Sec. 11" },
  correction: {
    label: "Correct my data",
    reference: "GDPR Art. 16 / DPDP Sec. 12",
  },
  erasure: { label: "Erase my data", reference: "GDPR Art. 17 / DPDP Sec. 12" },
  portability: { label: "Get a portable copy", reference: "GDPR Art. 20" },
  objection: { label: "Object to processing", reference: "GDPR Art. 21" },
  grievance: { label: "Raise a grievance", reference: "DPDP Sec. 13" },
}

const promises = [
  { icon: Ban, label: "Zero data selling" },
  { icon: Lock, label: "Encrypted storage" },
  { icon: UserCheck, label: "Full data control" },
  { icon: Cookie, label: "Zero ad cookies" },
] as const

export function PrivacyExperience({
  consentRecords = [],
  initialRequests = [],
  initialRequestType = "access",
  initialTab = "policy",
  isSubpage = false,
  loading = false,
  user,
}: Readonly<{
  consentRecords?: readonly ConsentRecordView[] | undefined
  initialRequests?: readonly PrivacyRequestView[] | undefined
  initialRequestType?: PrivacyRequestType | undefined
  initialTab?: CentreTab | undefined
  isSubpage?: boolean | undefined
  loading?: boolean
  user?: PrivacyCentreUser | null | undefined
}>) {
  const backHref = useLegalBackHref()
  const { consent, openPreferences } = useCookieConsent()
  const activeTab = initialTab
  const [copied, setCopied] = useState(false)

  const title = privacyTabs.find((tab) => tab.id === activeTab)?.title

  // Policy Accordion state
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    "section-1": true,
  })
  const allOpen = policySections.every((section) => openSections[section.id])

  const handleToggleAll = () => {
    if (allOpen) {
      setOpenSections({})
    } else {
      const next: Record<string, boolean> = {}
      for (const section of policySections) {
        next[section.id] = true
      }
      setOpenSections(next)
    }
  }

  const handleToggleSection = (id: string) => {
    setOpenSections((prev) => ({
      ...prev,
      [id]: !prev[id],
    }))
  }

  // Privacy requests state
  const [requests, setRequests] =
    useState<readonly PrivacyRequestView[]>(initialRequests)
  const [reqType, setReqType] = useState<PrivacyRequestType>(initialRequestType)
  const [reqDetails, setReqDetails] = useState("")
  const [guestEmail, setGuestEmail] = useState("")
  const submitPrivacyRequest = useCallback(
    async (previous: PrivacyRequestActionState, formData: FormData) => {
      const result = await submitPrivacyRequestAction(previous, formData)
      if (result?.ok) {
        const submitted = result.data.request
        setRequests((current) =>
          current.some((request) => request.id === submitted.id)
            ? current
            : [submitted, ...current],
        )
        setReqDetails("")
        setGuestEmail("")
        toast.success(`Request saved. Ticket #${submitted.ticketNumber}`)
      }
      return result
    },
    [],
  )
  const [requestState, requestAction, submittingReq] = useActionState(
    submitPrivacyRequest,
    null,
  )
  const requestFieldErrors =
    requestState && !requestState.ok
      ? requestState.error.fieldErrors
      : undefined

  const copyDpoEmail = useCallback(async () => {
    try {
      await navigator.clipboard.writeText("privacy@traketo.com")
      setCopied(true)
      toast.success("Privacy officer email copied to clipboard.")
      setTimeout(() => setCopied(false), 2000)
    } catch {
      window.location.href = "mailto:privacy@traketo.com"
    }
  }, [])

  return (
    <div
      className={
        loading
          ? "app-stage privacy-centre-shell exact-route-loading privacy-loading"
          : "app-stage privacy-centre-shell"
      }
      role={loading ? "status" : undefined}
      aria-label={
        loading
          ? `Loading ${isSubpage || activeTab !== "policy" ? title : "Privacy and Data Centre"}`
          : undefined
      }
    >
      <div
        className="device-frame privacy-centre-frame"
        id="app-device-viewport"
        inert={loading}
      >
        <main className="privacy-centre-page" id="main-content" tabIndex={0}>
          {/* Header */}
          <header className="privacy-centre-nav-header">
            <BackButton
              aria-label="Back"
              className="privacy-centre-back-btn"
              fallbackHref={(backHref || "/sign-in") as Route}
            >
              <ArrowLeft aria-hidden="true" />
            </BackButton>
            <h1>
              {isSubpage || activeTab !== "policy"
                ? title
                : "Privacy & Data Centre"}
            </h1>
          </header>

          <nav aria-label="Privacy sections" className="privacy-centre-tabs">
            {privacyTabs.map(({ id, icon: Icon, label }) => (
              <Link
                key={id}
                href={`/privacy/${id}` as Route}
                prefetch={loading ? false : null}
                aria-current={activeTab === id ? "page" : undefined}
              >
                <Icon aria-hidden="true" size={16} />
                {label}
              </Link>
            ))}
          </nav>
          {activeTab === "policy" && (
            <div className="privacy-section-container">
              <section
                aria-label="Core privacy promises"
                className="policy-promises"
              >
                {promises.map(({ icon: Icon, label }) => (
                  <span key={label}>
                    <Icon size={16} aria-hidden="true" />
                    {label}
                  </span>
                ))}
              </section>
              <div className="policy-toolbar">
                <div>
                  <strong>Policy sections ({policySections.length})</strong>
                  <small>Effective {privacyEffectiveDate}</small>
                </div>
                <button onClick={handleToggleAll} type="button">
                  {allOpen ? "Collapse all" : "Expand all"}
                </button>
              </div>
              {/* Interactive Accordion Section Cards */}
              <section aria-label="Policy sections" className="policy-list">
                {policySections.map((section) => {
                  const isOpen = !!openSections[section.id]
                  return (
                    <details
                      className="privacy-accordion-card"
                      key={section.id}
                      open={isOpen}
                    >
                      <summary
                        className="policy-summary"
                        onClick={(e: React.MouseEvent<HTMLElement>) => {
                          e.preventDefault()
                          handleToggleSection(section.id)
                        }}
                      >
                        <span aria-hidden="true">{section.number}</span>
                        <h2>{section.title}</h2>
                        <ChevronDown size={17} aria-hidden="true" />
                      </summary>
                      <div className="policy-body">{section.content}</div>
                    </details>
                  )
                })}
              </section>
            </div>
          )}

          {/* TAB 2: DATA INVENTORY */}
          {activeTab === "inventory" && (
            <div className="privacy-section-container">
              <p className="privacy-centre-description">
                See what we collect, why we use it and the legal basis for each
                category under GDPR Art. 6 and the DPDP Act 2023.
              </p>

              <div className="privacy-inventory-grid">
                {/* Category 1: Identity & Credentials */}
                <details className="privacy-inventory-card">
                  <summary>
                    <User size={18} aria-hidden="true" />
                    <span>
                      <strong>1. Identity &amp; Account Credentials</strong>
                      <small>Contractual Necessity (Art. 6.1b)</small>
                    </span>
                    <ChevronDown aria-hidden="true" size={17} />
                  </summary>
                  <div className="inventory-content">
                    <p>
                      Required to authenticate your identity, secure access, and
                      maintain account ownership.
                    </p>
                    <div className="privacy-inventory-details-grid">
                      <div className="privacy-inventory-detail-box">
                        <strong>Data Held</strong>
                        <p>
                          Email address, display name, password hash, session
                          tokens, and email verification status.
                        </p>
                      </div>
                      <div className="privacy-inventory-detail-box">
                        <strong>Processing Purpose</strong>
                        <p>
                          Authentication, fraud prevention, transactional
                          alerts, and regulatory communications.
                        </p>
                      </div>
                      <div className="privacy-inventory-detail-box">
                        <strong>Retention Window</strong>
                        <p>
                          Retained for the lifetime of your active account plus
                          30 days post-erasure request.
                        </p>
                      </div>
                      <div className="privacy-inventory-detail-box">
                        <strong>Third-Party Processors</strong>
                        <p>
                          Supabase (Database/Auth hosting), Resend
                          (Transactional dispatch).
                        </p>
                      </div>
                    </div>
                    <Link
                      className="privacy-inventory-link"
                      href={(user ? "/profile" : "/sign-in") as Route}
                      rel="nofollow"
                    >
                      <Pencil aria-hidden="true" className="size-3" />
                      <span>
                        {user
                          ? "Correct or update in Profile settings"
                          : "Sign in to update in Profile settings"}
                      </span>
                    </Link>
                  </div>
                </details>

                {/* Category 2: Habits, Tasks & Progression */}
                <details className="privacy-inventory-card">
                  <summary>
                    <Layers size={18} aria-hidden="true" />
                    <span>
                      <strong>2. Habits, Quests &amp; Progression Data</strong>
                      <small>Contractual Necessity (Art. 6.1b)</small>
                    </span>
                    <ChevronDown aria-hidden="true" size={17} />
                  </summary>
                  <div className="inventory-content">
                    <p>
                      Your core productivity content created to run daily
                      routines, timers, and goals.
                    </p>
                    <div className="privacy-inventory-details-grid">
                      <div className="privacy-inventory-detail-box">
                        <strong>Data Held</strong>
                        <p>
                          Task titles, descriptions, completion timestamps,
                          streaks, labels, and timer intervals.
                        </p>
                      </div>
                      <div className="privacy-inventory-detail-box">
                        <strong>Processing Purpose</strong>
                        <p>
                          Progression scoring, timer synchronization, and daily
                          habit analytics.
                        </p>
                      </div>
                      <div className="privacy-inventory-detail-box">
                        <strong>How points work</strong>
                        <p>
                          Task priority sets the base points. Low earns 10,
                          medium 20, high 35 and critical 50. Quick tasks count
                          too.
                        </p>
                        <p>
                          Each day you earn 100% of the first 200 base points,
                          50% of the next 200 and 20% after that. If a task
                          crosses a threshold, each part earns its own rate. We
                          round the daily total to whole points.
                        </p>
                        <p>
                          Every completed task counts toward your streak, even
                          when it earns no points.
                        </p>
                      </div>
                    </div>
                  </div>
                </details>

                {/* Category 3: Shared Study */}
                <details className="privacy-inventory-card">
                  <summary>
                    <UserCheck size={18} aria-hidden="true" />
                    <span>
                      <strong>3. Shared Study &amp; Collaboration</strong>
                      <small>Explicit Consent (Art. 6.1a)</small>
                    </span>
                    <ChevronDown aria-hidden="true" size={17} />
                  </summary>
                  <div className="inventory-content">
                    <p>
                      Generated only when you actively enter a collaborative
                      focus room.
                    </p>
                    <div className="privacy-inventory-details-grid">
                      <div className="privacy-inventory-detail-box">
                        <strong>Data Shared</strong>
                        <p>
                          Display name, the room&apos;s study subject, and your
                          live timer status (running, paused, and elapsed time).
                        </p>
                      </div>
                      <div className="privacy-inventory-detail-box">
                        <strong>Retention</strong>
                        <p>
                          Room membership and timer activity stay with your
                          study history until you reset your data or delete your
                          account. Join requests are deleted 30 days after a
                          room closes.
                        </p>
                      </div>
                    </div>
                  </div>
                </details>

                {/* Category 4: Device & Telemetry */}
                <details className="privacy-inventory-card">
                  <summary>
                    <HardDrive size={18} aria-hidden="true" />
                    <span>
                      <strong>4. Device, Telemetry &amp; Offline Cache</strong>
                      <small>Legitimate Interest (Art. 6.1f)</small>
                    </span>
                    <ChevronDown aria-hidden="true" size={17} />
                  </summary>
                  <div className="inventory-content">
                    <p>
                      Necessary to prevent brute-force attacks, synchronize
                      offline state, and debug app crashes.
                    </p>
                    <div className="privacy-inventory-details-grid">
                      <div className="privacy-inventory-detail-box">
                        <strong>Data Held</strong>
                        <p>
                          IP address and browser user-agent of each sign-in
                          session (deleted 30 days after the session expires),
                          your timezone ({user?.timezone ?? "UTC"}), and
                          encrypted offline IndexedDB blobs.
                        </p>
                      </div>
                      <div className="privacy-inventory-detail-box">
                        <strong>Security Control</strong>
                        <p>
                          This browser stores encrypted snapshots and pending
                          changes for offline use. Your device passcode protects
                          those local copies.
                        </p>
                      </div>
                    </div>
                  </div>
                </details>

                {/* Category 5: Security & Audit Logs */}
                <details className="privacy-inventory-card">
                  <summary>
                    <Lock size={18} aria-hidden="true" />
                    <span>
                      <strong>5. Security &amp; Audit Logs</strong>
                      <small>Legal Obligation (Art. 6.1c)</small>
                    </span>
                    <ChevronDown aria-hidden="true" size={17} />
                  </summary>
                  <div className="inventory-content">
                    <p>
                      Kept to secure your account and to show which agreements
                      and consents you gave.
                    </p>
                    <div className="privacy-inventory-details-grid">
                      <div className="privacy-inventory-detail-box">
                        <strong>Data Held</strong>
                        <p>
                          Sign-in sessions, hashed one-time verification and
                          password reset codes, and the timestamps of agreements
                          and consent changes.
                        </p>
                      </div>
                      <div className="privacy-inventory-detail-box">
                        <strong>Retention Policy</strong>
                        <p>
                          Expired sessions are deleted after 30 days and expired
                          codes after 24 hours. Agreement and consent timestamps
                          are kept for the life of the account.
                        </p>
                      </div>
                    </div>
                  </div>
                </details>
              </div>
            </div>
          )}

          {/* TAB 3: CONSENT GOVERNANCE & AUDIT LEDGER */}
          {activeTab === "consent" && (
            <div className="privacy-section-container">
              <div className="consent-options">
                <button onClick={openPreferences} type="button">
                  <Cookie aria-hidden="true" size={19} />
                  <span>
                    Cookie preferences
                    <small>
                      {consent === "essential"
                        ? "Essential cookies only"
                        : consent === "preferences"
                          ? "Optional preferences allowed"
                          : "Choose what this browser remembers"}
                    </small>
                  </span>
                  <ChevronRight aria-hidden="true" size={17} />
                </button>
                <Link href={user ? "/profile/data" : "/sign-in"} rel="nofollow">
                  <SlidersHorizontal aria-hidden="true" size={19} />
                  <span>
                    Account settings
                    <small>
                      {user
                        ? "Manage data and email reminders"
                        : "Sign in to manage data and reminders"}
                    </small>
                  </span>
                  <ChevronRight aria-hidden="true" size={17} />
                </Link>
              </div>
              <section className="consent-records">
                <h2>
                  <Clock aria-hidden="true" size={17} />
                  Your consent record
                </h2>
                {consentRecords.length === 0 ? (
                  <p>
                    {user
                      ? "No sign-up acceptance is recorded for this account."
                      : "Sign in to see which agreements you accepted and when."}
                  </p>
                ) : (
                  <ul>
                    {consentRecords.map((item) => (
                      <li key={item.id}>
                        <strong>{item.item}</strong>
                        <small>Version {item.version}</small>
                        <p>
                          Accepted <span>{item.givenAt}</span>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          )}
          {/* TAB 4: RIGHTS DESK & REQUESTS */}
          {activeTab === "rights" && (
            <div className="privacy-section-container">
              <div className="privacy-request-card-box">
                <form
                  action={loading ? undefined : requestAction}
                  className="privacy-section-container"
                >
                  <div className="privacy-form-group">
                    <label className="privacy-form-label" htmlFor="guestEmail">
                      Reply email
                    </label>
                    <input
                      className="privacy-form-input"
                      id="guestEmail"
                      name={user ? undefined : "guestEmail"}
                      readOnly={!!user}
                      onChange={(e) => setGuestEmail(e.target.value)}
                      placeholder="you@example.com"
                      required={!user}
                      type="email"
                      value={user?.email ?? guestEmail}
                    />
                    {requestFieldErrors?.guestEmail?.[0] ? (
                      <small className="privacy-form-error" role="alert">
                        {requestFieldErrors.guestEmail[0]}
                      </small>
                    ) : null}
                  </div>

                  <div className="privacy-form-group">
                    <label
                      className="privacy-form-label"
                      htmlFor="privacyRequestType"
                    >
                      Request type
                    </label>
                    <select
                      className="privacy-form-select"
                      id="privacyRequestType"
                      aria-describedby="request-reference"
                      name="type"
                      onChange={(e) =>
                        setReqType(e.target.value as PrivacyRequestType)
                      }
                      value={reqType}
                    >
                      {privacyRequestTypes.map((type) => (
                        <option key={type} value={type}>
                          {requestOptions[type].label}
                        </option>
                      ))}
                    </select>
                    <small id="request-reference">
                      {requestOptions[reqType].reference}
                    </small>
                  </div>
                  <div className="privacy-form-group">
                    <label
                      className="privacy-form-label"
                      htmlFor="privacyRequestDetails"
                    >
                      Request details
                    </label>
                    <textarea
                      className="privacy-form-textarea"
                      id="privacyRequestDetails"
                      maxLength={2_000}
                      minLength={20}
                      name="details"
                      onChange={(e) => setReqDetails(e.target.value)}
                      placeholder="What data does this concern, and what would you like us to do?"
                      aria-describedby="request-limit"
                      required
                      rows={3}
                      value={reqDetails}
                    />
                    <small id="request-limit">
                      <span>Minimum 20 characters</span>
                      <span>{reqDetails.length}/2000</span>
                    </small>
                    {requestFieldErrors?.details?.[0] ? (
                      <small className="privacy-form-error" role="alert">
                        {requestFieldErrors.details[0]}
                      </small>
                    ) : null}
                  </div>
                  {requestState &&
                  !requestState.ok &&
                  !requestState.error.fieldErrors ? (
                    <p className="privacy-form-alert" role="alert">
                      {requestState.error.message}
                    </p>
                  ) : null}
                  <button
                    className="privacy-submit-btn"
                    disabled={
                      submittingReq ||
                      reqDetails.trim().length < 20 ||
                      (!user && !guestEmail.trim())
                    }
                    type="submit"
                  >
                    <Send aria-hidden="true" />
                    <span>
                      {submittingReq ? "Submitting…" : "Submit request"}
                    </span>
                  </button>
                </form>
              </div>

              <p className="privacy-centre-description">
                Exercise your rights under GDPR (Articles 15–22) and India DPDP
                Act 2023 (Sections 11–13). Requests are reviewed within 72 hours
                and completed within 30 days statutory maximum.
              </p>

              {/* Requests Tracker */}
              <div className="privacy-request-card-box">
                <h2>Request history ({requests.length})</h2>
                <p>
                  {user
                    ? requests.length
                      ? "Reload to check for updates."
                      : "Your requests will appear here."
                    : "Guest requests are tracked in this browser for up to 180 days."}
                </p>
                <div className="privacy-requests-tracking-list">
                  {requests.map((req) => (
                    <div className="privacy-request-track-card" key={req.id}>
                      <div className="privacy-request-track-header">
                        <span className="privacy-request-ticket">
                          <span>{req.ticketNumber}</span>
                          <span className="text-muted-foreground font-normal">
                            · {req.type}
                          </span>
                        </span>
                        <span
                          className={`privacy-request-status-pill privacy-request-status-pill--${req.status}`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <p className="privacy-request-track-details">
                        {req.details}
                      </p>
                      <div className="privacy-request-track-footer">
                        <span>
                          Submitted{" "}
                          {new Date(req.createdAt).toLocaleDateString("en-GB", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </span>
                        <button
                          className="privacy-copy-ticket-btn"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(
                                req.ticketNumber,
                              )
                              toast.success("Ticket reference copied!")
                            } catch {
                              toast.error(
                                "Couldn’t copy. Select the ticket number to copy it manually.",
                              )
                            }
                          }}
                          type="button"
                        >
                          <Copy aria-hidden="true" className="size-3" />
                          <span>Copy ticket</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* OFFICIAL DPO CONTACT FOOTER (ON ALL TABS) */}
          <footer className="privacy-centre-contact-card">
            <div className="privacy-centre-contact-card__left">
              <span className="privacy-centre-contact-card__icon">
                <Mail aria-hidden="true" />
              </span>
              <div className="privacy-centre-contact-card__copy">
                <small>Data Protection &amp; Grievance Officer</small>
                <strong>Sourav Verma · Traketo Privacy Operations</strong>
                <p>Jammu &amp; Kashmir, India · Response in under 72 hours</p>
              </div>
            </div>
            <div className="privacy-centre-contact-card__actions">
              <button
                className="privacy-centre-copy-btn"
                onClick={copyDpoEmail}
                type="button"
              >
                {copied ? (
                  <Check aria-hidden="true" className="text-emerald-600" />
                ) : (
                  <Copy aria-hidden="true" />
                )}
                <span>{copied ? "Copied!" : "privacy@traketo.com"}</span>
              </button>
              <a
                className="privacy-centre-email-btn"
                href="mailto:privacy@traketo.com"
              >
                <Mail aria-hidden="true" />
                <span>Email DPO</span>
              </a>
            </div>
          </footer>
        </main>
      </div>
    </div>
  )
}
