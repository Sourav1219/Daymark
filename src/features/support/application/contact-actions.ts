"use server"

import { createHash } from "node:crypto"

import { headers } from "next/headers"
import { z } from "zod"

import { sendContactMessage } from "@/features/support/delivery/contact-email"
import { validationFailure } from "@/lib/actions/action-helpers"
import type { ActionResult } from "@/lib/actions/action-result"
import { emailFromServerEnv } from "@/lib/env/schema"
import { readServerEnv } from "@/lib/env/server"
import { logger } from "@/lib/observability/logger"
import { enforceRateLimit } from "@/lib/rate-limit/rate-limiter"

const topics = {
  account: "Account & sign-in",
  feedback: "Feedback or suggestion",
  other: "Something else",
  privacy: "Privacy & my data",
  product: "Tasks, reminders & focus",
  "shared-study": "Shared study",
} as const

const contactSchema = z.object({
  email: z.string().trim().pipe(z.email().max(320)),
  message: z
    .string()
    .trim()
    .min(10, "Write at least 10 characters so we can help.")
    .max(2_000, "Keep the message to 2,000 characters or fewer."),
  name: z.string().trim().min(1, "Enter your name.").max(100),
  topic: z.enum(Object.keys(topics) as [keyof typeof topics]),
  // Real visitors never see or fill this field. Bots usually do.
  website: z.string().max(0).optional(),
})

export type ContactActionResult = ActionResult<{ sent: true }>

export async function sendContactMessageAction(
  input: unknown,
): Promise<ContactActionResult> {
  const parsed = contactSchema.safeParse(input)
  if (!parsed.success) {
    // A filled honeypot gets the same answer as success so bots learn nothing.
    if (
      typeof input === "object" &&
      input !== null &&
      "website" in input &&
      input.website
    ) {
      return { data: { sent: true }, ok: true }
    }
    return validationFailure(
      "Review the highlighted fields and try again.",
      parsed.error.flatten().fieldErrors,
    )
  }

  const limit = await enforceRateLimit({
    headers: await headers(),
    policy: "account",
    userId: `contact:${createHash("sha256").update(parsed.data.email.toLowerCase()).digest("hex")}`,
  })
  if (limit && !limit.success) {
    return {
      error: {
        code: "RATE_LIMITED",
        message: "Too many messages. Please wait a minute and try again.",
      },
      ok: false,
    }
  }

  const env = readServerEnv()
  const from = emailFromServerEnv(env)
  if (!env.RESEND_API_KEY || !from) {
    // The client falls back to opening the visitor's mail app.
    return {
      error: {
        code: "STORAGE_UNAVAILABLE",
        message: "Email sending is not available right now.",
      },
      ok: false,
    }
  }

  try {
    await sendContactMessage(
      { apiKey: env.RESEND_API_KEY, from },
      {
        email: parsed.data.email,
        message: parsed.data.message,
        name: parsed.data.name,
        to:
          parsed.data.topic === "privacy"
            ? "privacy@traketo.com"
            : "support@traketo.com",
        topicLabel: topics[parsed.data.topic],
      },
    )
  } catch (error) {
    logger.error(
      "Contact message could not be delivered",
      error instanceof Error ? error : undefined,
    )
    return {
      error: {
        code: "INTERNAL_ERROR",
        message: "We could not send your message. Please try again shortly.",
      },
      ok: false,
    }
  }

  return { data: { sent: true }, ok: true }
}
