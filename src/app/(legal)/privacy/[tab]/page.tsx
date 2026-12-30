import type { Metadata } from "next"
import "@/app/styles/legal-pages.css"
import "@/app/styles/privacy-centre.css"

import { notFound, redirect } from "next/navigation"
import type { CentreTab } from "@/features/privacy/ui/privacy-experience"
import { isPrivacyTab, PrivacyPageContent, validTabs } from "../privacy-page"

const tabTitles: Record<CentreTab, string> = {
  consent: "Consent Controls & Record",
  inventory: "Data Inventory & Lawful Bases",
  policy: "Official Statutory Policy",
  rights: "Statutory Privacy Rights Desk",
}

export function generateStaticParams() {
  return [...validTabs, "actions"].map((tab) => ({ tab }))
}

export const dynamicParams = false

export async function generateMetadata(props: {
  params: Promise<{ tab: string }>
}): Promise<Metadata> {
  const { tab } = await props.params
  if (tab === "actions") {
    return {
      title: "Data Controls · Profile Settings",
    }
  }
  if (!isPrivacyTab(tab)) {
    notFound()
  }
  const title = `${tabTitles[tab]} · Privacy & Data Centre`

  return {
    alternates: { canonical: `/privacy/${tab}` },
    description: `Traketo Privacy & Data Centre: ${tabTitles[tab]}`,
    openGraph: { url: `/privacy/${tab}` },
    title,
  }
}

export default async function PrivacySubpage(props: {
  params: Promise<{ tab: string }>
}) {
  const { tab } = await props.params
  if (tab === "actions") {
    redirect("/profile")
  }
  if (!isPrivacyTab(tab)) {
    notFound()
  }
  return <PrivacyPageContent initialTab={tab} isSubpage />
}
