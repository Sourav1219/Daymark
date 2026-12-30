import "server-only"

import { createHash, randomBytes } from "node:crypto"
import { cookies } from "next/headers"

import { getDatabase } from "@/db/client"
import { listPrivacyRequestsForBrowser } from "@/features/privacy/repositories/privacy-request-repository"

const receiptCookieName = "traketo-privacy-receipt"
const receiptFormat = /^[0-9a-f]{64}$/u

function receiptHash(receipt: string) {
  return createHash("sha256").update(receipt).digest("hex")
}

export async function createGuestPrivacyReceipt() {
  const cookieStore = await cookies()
  const existingReceipt = cookieStore.get(receiptCookieName)?.value
  const receipt =
    existingReceipt && receiptFormat.test(existingReceipt)
      ? existingReceipt
      : randomBytes(32).toString("hex")

  return {
    hash: receiptHash(receipt),
    save() {
      cookieStore.set(receiptCookieName, receipt, {
        httpOnly: true,
        maxAge: 180 * 24 * 60 * 60,
        path: "/privacy",
        sameSite: "strict",
        secure: process.env.NODE_ENV === "production",
      })
    },
  }
}

export async function getGuestPrivacyRequests() {
  const receipt = (await cookies()).get(receiptCookieName)?.value
  if (!receipt || !receiptFormat.test(receipt)) return []

  return listPrivacyRequestsForBrowser(getDatabase(), receiptHash(receipt))
}
