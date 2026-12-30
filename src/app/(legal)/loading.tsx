"use client"

import { usePathname } from "next/navigation"
import { PrivacyCentreLoadingState } from "@/features/privacy/ui/privacy-loading-state"
import { TermsLoadingState } from "@/components/system/management-loading-states"
import { PageSkeleton } from "@/components/system/page-skeleton"

export default function LegalLoading() {
  const pathname = usePathname()
  if (pathname === "/terms") return <TermsLoadingState />
  if (pathname === "/privacy" || pathname.startsWith("/privacy/")) {
    return <PrivacyCentreLoadingState />
  }

  return (
    <PageSkeleton
      description="Fetching the latest version of this document."
      eyebrow="Traketo"
      title="Loading"
    />
  )
}
