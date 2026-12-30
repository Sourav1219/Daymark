import "server-only"

import { Resend } from "resend"

import { escapeHtml } from "@/lib/formatting/escape-html"
import { withDeadline } from "@/lib/timeouts"

const contactDeadlineMilliseconds = 10_000

export type ContactMessage = Readonly<{
  email: string
  message: string
  name: string
  topicLabel: string
  /** Mailbox that should receive the message. */
  to: string
}>

/**
 * Forwards a contact-form message to the support mailbox. The sender's address
 * is only used as Reply-To; mail is always sent from the configured domain, so
 * a visitor cannot make Traketo send mail that appears to come from anyone else.
 */
export async function sendContactMessage(
  config: Readonly<{ apiKey: string; from: string }>,
  input: ContactMessage,
): Promise<void> {
  const client = new Resend(config.apiKey)
  const { data, error } = await withDeadline(
    client.emails.send({
      from: `Traketo Contact <${config.from}>`,
      html: [
        `<p><strong>Topic:</strong> ${escapeHtml(input.topicLabel)}</p>`,
        `<p><strong>From:</strong> ${escapeHtml(input.name)} &lt;${escapeHtml(input.email)}&gt;</p>`,
        `<p style="white-space:pre-wrap">${escapeHtml(input.message)}</p>`,
      ].join(""),
      replyTo: input.email,
      subject: `Traketo: ${input.topicLabel}`,
      text: `Topic: ${input.topicLabel}\nFrom: ${input.name} <${input.email}>\n\n${input.message}`,
      to: input.to,
    }),
    contactDeadlineMilliseconds,
    "Contact message delivery",
  )
  if (error || !data?.id) {
    throw new Error("Contact email provider rejected the message.")
  }
}
