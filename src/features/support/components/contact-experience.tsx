"use client"

import { useState, useTransition, type FormEvent } from "react"
import type { Route } from "next"
import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckSquare,
  UserRound,
  Copy,
  HelpCircle,
  KeyRound,
  Mail,
  Send,
  ShieldCheck,
  Lightbulb,
} from "lucide-react"

import { BackButton } from "@/components/ui/back-button"
import { sendContactMessageAction } from "@/features/support/application/contact-actions"
import { useLegalBackHref } from "@/components/legal/legal-shell-context"

const contactTopics = [
  {
    icon: KeyRound,
    label: "Account & sign-in",
    short: "Account",
    prompt: "Share the details of your account or sign-in issue.",
    value: "account",
  },
  {
    icon: CheckSquare,
    label: "Tasks, reminders & focus",
    short: "Tasks",
    prompt: "Tell us about your tasks, reminders or focus timer.",
    value: "product",
  },
  {
    icon: BookOpen,
    label: "Shared study",
    short: "Study",
    prompt: "What do you need help with in shared study?",
    value: "shared-study",
  },
  {
    icon: ShieldCheck,
    label: "Privacy & my data",
    short: "Privacy",
    prompt: "What would you like to know or change about your data?",
    value: "privacy",
  },
  {
    icon: Lightbulb,
    label: "Feedback or suggestion",
    short: "Feedback",
    prompt: "What would make Traketo work better for you?",
    value: "feedback",
  },
  {
    icon: HelpCircle,
    label: "Something else",
    short: "Other",
    prompt: "How can we help?",
    value: "other",
  },
] as const

type ContactTopic = (typeof contactTopics)[number]["value"]

type ContactExperienceProps = Readonly<{
  initialEmail?: string | undefined
  initialName?: string | undefined
}>

export function ContactExperience({
  initialEmail,
  initialName,
}: ContactExperienceProps) {
  const backHref = useLegalBackHref()
  const [name, setName] = useState(initialName ?? "")
  const [email, setEmail] = useState(initialEmail ?? "")
  const [message, setMessage] = useState("")
  const [topic, setTopic] = useState<ContactTopic>("account")
  const [copied, setCopied] = useState(false)
  const [website, setWebsite] = useState("")
  const [sent, setSent] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<
    Readonly<Record<string, readonly string[]>>
  >({})
  const [sending, startSending] = useTransition()

  const isPrivacyTopic = topic === "privacy"
  const targetEmail = isPrivacyTopic
    ? "privacy@traketo.com"
    : "support@traketo.com"

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(targetEmail)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // Browser blocked clipboard; email is visible on screen
    }
  }

  const openMailApp = () => {
    const topicLabel =
      contactTopics.find((option) => option.value === topic)?.label ??
      "General question"
    const body = [
      `Name: ${name.trim() || initialName?.trim() || "User"}`,
      `Email: ${email.trim() || initialEmail?.trim() || "Unspecified"}`,
      `Topic: ${topicLabel}`,
      "",
      message.trim(),
    ].join("\n")

    window.location.assign(
      `mailto:${targetEmail}?subject=${encodeURIComponent(`Traketo: ${topicLabel}`)}&body=${encodeURIComponent(body)}`,
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending || !ready) return
    setErrorMessage(null)
    setFieldErrors({})

    startSending(async () => {
      const result = await sendContactMessageAction({
        email: email.trim() || initialEmail?.trim() || "",
        message,
        name: name.trim() || initialName?.trim() || "",
        topic,
        website,
      })

      if (result.ok) {
        setSent(true)
        setMessage("")
        return
      }
      if (result.error.code === "STORAGE_UNAVAILABLE") {
        // Email sending is not configured here; hand over to the mail app.
        openMailApp()
        return
      }
      setFieldErrors(result.error.fieldErrors ?? {})
      setErrorMessage(result.error.message)
    })
  }

  const ready = Boolean(
    name.trim() && email.trim() && message.trim().length >= 10,
  )

  return (
    <div className="app-stage contact-shell">
      <div className="device-frame contact-frame" id="app-device-viewport">
        <main
          className="report-page contact-page"
          id="main-content"
          tabIndex={0}
        >
          <header>
            <BackButton
              aria-label="Back"
              className="report-page__back"
              fallbackHref={backHref as Route}
            >
              <ArrowLeft aria-hidden="true" size={20} />
            </BackButton>
            <h1>Contact us</h1>
          </header>
          <form
            className="contact-form"
            onSubmit={handleSubmit}
            onChange={() => {
              setSent(false)
              setErrorMessage(null)
            }}
          >
            <fieldset disabled={sending}>
              <legend>Choose a topic</legend>
              <div className="report-page__topics">
                {contactTopics.map(({ value, short, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    aria-label={label}
                    aria-pressed={topic === value}
                    onClick={() => {
                      setTopic(value)
                      setCopied(false)
                      setSent(false)
                      setErrorMessage(null)
                    }}
                  >
                    <Icon size={16} aria-hidden="true" />
                    {short}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="report-page__field">
              Your name
              <span className="report-page__email">
                <UserRound size={18} aria-hidden="true" />
                <input
                  disabled={sending}
                  autoComplete="name"
                  maxLength={100}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="What should we call you?"
                  required
                  type="text"
                  value={name}
                />
              </span>
            </label>
            <label className="report-page__field">
              Reply email
              <span className="report-page__email">
                <Mail size={18} aria-hidden="true" />
                <input
                  disabled={sending}
                  autoCapitalize="none"
                  autoComplete="email"
                  maxLength={320}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="Where should we reply?"
                  required
                  type="email"
                  value={email}
                />
              </span>
            </label>
            <div className="report-page__field">
              <div className="report-page__label">
                <label htmlFor="contact-message">Message</label>
                <small>{message.length}/2000</small>
              </div>
              <textarea
                id="contact-message"
                disabled={sending}
                maxLength={2000}
                minLength={10}
                onChange={(event) => setMessage(event.target.value)}
                placeholder={
                  contactTopics.find((item) => item.value === topic)?.prompt
                }
                required
                value={message}
              />
              <p>
                {message.length > 0 && message.trim().length < 10 ? (
                  "Write at least 10 characters."
                ) : (
                  <>
                    <ShieldCheck size={16} aria-hidden="true" />
                    Leave out passwords and verification codes.
                  </>
                )}
              </p>
            </div>
            {/* Honeypot: hidden from people and assistive tech, bots fill it. */}
            <div aria-hidden="true" className="sr-only">
              <label>
                Leave this field empty
                <input
                  autoComplete="off"
                  name="website"
                  onChange={(event) => setWebsite(event.target.value)}
                  tabIndex={-1}
                  type="text"
                  value={website}
                />
              </label>
            </div>

            {errorMessage ? (
              <p role="alert">
                {errorMessage}
                {fieldErrors.message?.[0] ? ` ${fieldErrors.message[0]}` : ""}
              </p>
            ) : null}
            {sent ? (
              <p role="status">
                Message sent. We will reply to {email || initialEmail} soon.
              </p>
            ) : null}

            <button
              className="report-page__submit"
              disabled={sending || !ready}
              type="submit"
            >
              <Send size={17} aria-hidden="true" />
              {sending ? "Sending…" : "Send message"}
            </button>
          </form>
          <div className="contact-direct">
            <a href={`mailto:${targetEmail}`}>{targetEmail}</a>
            <button
              type="button"
              onClick={handleCopyEmail}
              aria-label={copied ? "Copied" : "Copy email"}
            >
              {copied ? (
                <Check size={15} aria-hidden="true" />
              ) : (
                <Copy size={15} aria-hidden="true" />
              )}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </main>
      </div>
    </div>
  )
}
