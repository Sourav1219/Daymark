import type { Metadata } from "next"
import "@/app/styles/legal-pages.css"
import "@/app/styles/privacy-centre.css"

import { isPrivacyTab, PrivacyPageContent } from "./privacy-page"

export const metadata: Metadata = {
  alternates: { canonical: "/privacy" },
  description:
    "Official Privacy Policy, personal data inventory, consent controls, and statutory rights.",
  openGraph: { url: "/privacy" },
  title: "Privacy & Data Centre",
}

export default async function PrivacyPage(props: {
  searchParams?: Promise<{ request?: string; tab?: string }>
}) {
  const params = await props.searchParams
  return (
    <PrivacyPageContent
      initialTab={isPrivacyTab(params?.tab) ? params.tab : "policy"}
      initialRequestType={
        params?.request === "correction" ? "correction" : "access"
      }
    />
  )
}
