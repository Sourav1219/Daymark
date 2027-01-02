"use client"

import Link from "next/link"
import { ArrowLeft } from "lucide-react"

import "@/app/styles/profile-redesign.css"

import {
  ConsentControlsCard,
  DataCard,
  DeleteAccountCard,
  ResetAccountDataCard,
} from "@/features/authentication/ui/security-data-panel"
import type { EmailReminderConsent } from "@/features/reminders/application/actions"

export function ProfileDataExperience({
  emailReminderConsent,
  hasPassword,
}: Readonly<{
  emailReminderConsent: EmailReminderConsent
  hasPassword: boolean
}>) {
  return (
    <div className="pf pf-data">
      <header className="pf-back">
        <Link
          aria-label="Back to Profile"
          className="pf-back__link"
          href="/profile"
        >
          <ArrowLeft aria-hidden="true" />
        </Link>
        <h1>Data &amp; consent</h1>
      </header>

      <section aria-labelledby="pf-allow-heading" className="pf-group">
        <h2 id="pf-allow-heading">Preferences</h2>
        <ConsentControlsCard
          compact
          emailReminderConsent={emailReminderConsent}
          pushPublicKey={null}
        />
      </section>
      <section aria-labelledby="pf-data-heading" className="pf-group">
        <h2 id="pf-data-heading">Account data</h2>
        <div className="pf-card pf-data__export">
          <DataCard compact />
        </div>
      </section>
      <section aria-labelledby="pf-removal-heading" className="pf-group">
        <h2 id="pf-removal-heading">Reset or delete</h2>
        <ul className="pf-card pf-list">
          <li>
            <ResetAccountDataCard compact />
          </li>
          <li>
            <DeleteAccountCard compact hasPassword={hasPassword} />
          </li>
        </ul>
      </section>
    </div>
  )
}
