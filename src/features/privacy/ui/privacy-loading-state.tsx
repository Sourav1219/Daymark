"use client"

import { Suspense } from "react"
import { usePathname, useSearchParams } from "next/navigation"
import "@/app/styles/privacy-centre.css"
import { PrivacyExperience, privacyTabs } from "./privacy-experience"

function QueryPrivacyLoading() {
  const params = useSearchParams()
  const tab = privacyTabs.find(({ id }) => id === params.get("tab"))
  return (
    <PrivacyExperience
      loading
      initialTab={tab?.id}
      initialRequestType={
        params.get("request") === "correction" ? "correction" : "access"
      }
    />
  )
}

export function PrivacyCentreLoadingState() {
  const pathname = usePathname()
  const tab = privacyTabs.find(({ id }) => pathname === `/privacy/${id}`)
  if (tab) return <PrivacyExperience loading isSubpage initialTab={tab.id} />

  return (
    <Suspense fallback={<PrivacyExperience loading />}>
      <QueryPrivacyLoading />
    </Suspense>
  )
}
