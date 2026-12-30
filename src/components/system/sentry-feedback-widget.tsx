"use client"

import {
  Bug,
  CircleCheck,
  Lightbulb,
  LoaderCircle,
  MessageCircle,
  Palette,
  Send,
  ShieldCheck,
  Mail,
  ArrowLeft,
  Zap,
} from "lucide-react"
import { type FormEvent, useState } from "react"
import Link from "next/link"
import { loadSentryClient } from "@/lib/observability/sentry-client"

type FeedbackStatus = "idle" | "sending" | "sent" | "error"

const ISSUE_CATEGORIES = [
  {
    icon: Bug,
    id: "bug",
    label: "Bug",
    hint: "What did you do, and what happened instead?",
  },
  {
    icon: Palette,
    id: "ui",
    label: "Design",
    hint: "What looks wrong, and where did you see it?",
  },
  {
    icon: Zap,
    id: "speed",
    label: "Speed",
    hint: "What felt slow, and how long did it take?",
  },
  {
    icon: Lightbulb,
    id: "idea",
    label: "Suggestion",
    hint: "What would you like to improve?",
  },
  {
    icon: MessageCircle,
    id: "other",
    label: "Other",
    hint: "Tell us more about the issue.",
  },
] as const

export function ReportProblemForm() {
  const [status, setStatus] = useState<FeedbackStatus>("idle")
  const [category, setCategory] = useState<string>("bug")
  const [description, setDescription] = useState("")
  const sending = status === "sending"
  const selected =
    ISSUE_CATEGORIES.find((item) => item.id === category) ?? ISSUE_CATEGORIES[0]

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = event.currentTarget
    const formData = new FormData(form)
    const email = String(formData.get("email") ?? "").trim()
    const message = String(formData.get("message") ?? "").trim()

    if (!message || sending) return

    setStatus("sending")
    try {
      // Load (and initialise) the SDK on demand, so it stays off the critical
      // path and a report sent before idle-time loading is never dropped.
      const sentry = await loadSentryClient()
      await sentry.captureFeedback({
        message,
        ...(email ? { email } : {}),
        source: "user-feedback-widget",
        tags: { category, source: "user-feedback-widget" },
        url: window.location.href,
      })
      form.reset()
      setStatus("sent")
    } catch (error) {
      console.error("Failed to send Sentry feedback:", error)
      setStatus("error")
    }
  }

  if (status === "sent")
    return (
      <div className="report-page report-page__sent" role="status">
        <CircleCheck size={40} aria-hidden="true" />
        <h1>Thanks for the heads-up</h1>
        <p>Your report was sent to the Traketo team.</p>
        <Link href="/profile" replace className="report-page__submit">
          Done
        </Link>
      </div>
    )
  return (
    <div className="report-page">
      <header>
        <Link
          href="/profile"
          replace
          aria-label="Back to Profile"
          className="report-page__back"
        >
          <ArrowLeft size={19} aria-hidden="true" />
        </Link>
        <h1>Report a problem</h1>
      </header>
      <form onSubmit={handleSubmit}>
        <fieldset disabled={sending}>
          <legend>Issue type</legend>
          <div className="report-page__topics">
            {ISSUE_CATEGORIES.map(({ id, icon: Icon, label }) => (
              <button
                type="button"
                key={id}
                aria-pressed={category === id}
                onClick={() => setCategory(id)}
              >
                <Icon size={17} aria-hidden="true" />
                {label}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="report-page__field">
          <div className="report-page__label">
            <label htmlFor="report-description">
              {category === "idea" ? "Your idea" : "What happened?"}
            </label>
            <small>{description.length}/2000</small>
          </div>
          <textarea
            id="report-description"
            name="message"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
            maxLength={2000}
            required
            rows={4}
            readOnly={sending}
            placeholder={selected.hint}
          />
        </div>
        <div className="report-page__field">
          <label htmlFor="report-email">
            Email <small>(optional)</small>
          </label>
          <div className="report-page__email">
            <Mail size={17} aria-hidden="true" />
            <input
              id="report-email"
              autoComplete="email"
              inputMode="email"
              name="email"
              type="email"
              readOnly={sending}
              placeholder="Where should we reply?"
            />
          </div>
        </div>
        <p>
          <ShieldCheck size={17} aria-hidden="true" />
          Page URL and basic device details included. Don’t share passwords or
          codes.
        </p>
        {status === "error" && (
          <p role="alert">We couldn’t send the report. Please try again.</p>
        )}
        <button
          className="report-page__submit"
          type="submit"
          disabled={sending || !description.trim()}
        >
          {sending ? (
            <LoaderCircle
              className="report-page__spinner"
              size={17}
              aria-hidden="true"
            />
          ) : (
            <Send size={17} aria-hidden="true" />
          )}
          {sending ? "Sending…" : "Send report"}
        </button>
      </form>
    </div>
  )
}
