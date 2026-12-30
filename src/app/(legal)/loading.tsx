"use client"

import { usePathname } from "next/navigation"
import { PrivacyCentreLoadingState } from "@/features/privacy/ui/privacy-loading-state"
import {
  AboutLoadingState,
  ContactLoadingState,
  TermsLoadingState,
} from "@/components/system/management-loading-states"

export default function LegalLoading() {
  const pathname = usePathname()
  if (pathname === "/about") return <AboutLoadingState />
  if (pathname === "/terms") return <TermsLoadingState />
  if (pathname === "/privacy" || pathname.startsWith("/privacy/")) {
    return <PrivacyCentreLoadingState />
  }

  return <ContactLoadingState />
}
