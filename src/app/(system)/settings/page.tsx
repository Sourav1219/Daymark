import type { Metadata } from "next"
import "@/app/styles/notifications.css"
import Link from "next/link"
import { BellRing, Download, FileText, Globe, ShieldCheck } from "lucide-react"

import { PageHeading } from "@/components/system/page-heading"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { requireWorkspaceAccess } from "@/features/authentication/server/authorization"
import { QuestPagination } from "@/features/quests/components/quest-pagination"
import { parseQuestPage } from "@/features/quests/domain/types"
import { getQuestList } from "@/features/quests/queries/quest-query-service"
import { emailDeliveryEnabled } from "@/features/reminders/delivery/resend-reminder-provider"
import { ReminderManager } from "@/features/reminders/components/reminder-manager"
import { ReminderInboxPanel } from "@/features/reminders/components/notification-menu"
import { TimezoneLink } from "./timezone-link"
import {
  getReminderInbox,
  getReminderList,
} from "@/features/reminders/queries/reminder-query-service"
import { getUserSettings } from "@/features/reminders/queries/user-settings-query-service"
import { OfflineStorageControl } from "@/features/offline/components/offline-storage-control"
import { CookieSettingsButton } from "@/features/privacy/ui/cookie-consent-provider"

export const metadata: Metadata = { title: "Settings" }

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ reminderPage?: string | string[] }>
}) {
  const page = parseQuestPage((await searchParams).reminderPage)
  const access = await requireWorkspaceAccess()
  const now = new Date()
  const [settings, reminders, quests, reminderInbox] = await Promise.all([
    getUserSettings(access),
    getReminderList(access, undefined, page),
    getQuestList(access, "active"),
    getReminderInbox(access, { now }),
  ])

  return (
    <div className="grid gap-section">
      <PageHeading
        description="Tune dates, reminders, and offline access around your routine."
        eyebrow="Settings"
        title="Settings"
      />
      <section aria-labelledby="preferences-heading" className="grid gap-4">
        <div>
          <h2 className="text-lg font-semibold" id="preferences-heading">
            Preferences
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Keep dates, reminders, and offline access aligned with your routine.
          </p>
        </div>
        <div className="grid gap-5 xl:grid-cols-2">
          <Card className="border-border-soft bg-card/75 shadow-panel xl:col-span-2">
            <CardHeader>
              <div className="flex items-center gap-3">
                <Globe aria-hidden="true" className="size-5 text-system-blue" />
                <div>
                  <CardTitle>Date and time</CardTitle>
                  <CardDescription>
                    Your timezone decides when a day starts and ends for tasks,
                    reminders and streaks.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <TimezoneLink />
            </CardContent>
          </Card>

          <Card className="border-border-soft bg-card/75 shadow-panel xl:col-span-2">
            <CardHeader>
              <div className="flex items-center gap-3">
                <BellRing
                  aria-hidden="true"
                  className="size-5 text-system-blue"
                />
                <div>
                  <CardTitle>Reminder inbox</CardTitle>
                  <CardDescription>
                    See open tasks with less than 30 minutes remaining.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <ReminderInboxPanel
                inbox={reminderInbox}
                referenceNow={now.toISOString()}
                timezone={settings.timezone}
              />
            </CardContent>
          </Card>

          <Card className="border-border-soft bg-card/75 shadow-panel">
            <CardHeader>
              <div className="flex items-center gap-3">
                <BellRing
                  aria-hidden="true"
                  className="size-5 text-mana-violet"
                />
                <div>
                  <CardTitle id="task-reminders">Task reminders</CardTitle>
                  <CardDescription>
                    Create, edit, or cancel one-shot delivery schedules.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-6">
                <Link
                  className="font-bold text-system-blue"
                  href="/profile/notifications"
                >
                  Browser notifications
                </Link>
                <ReminderManager
                  emailDeliveryEnabled={emailDeliveryEnabled()}
                  quests={quests.map(({ id, title }) => ({ id, title }))}
                  reminders={reminders.slice(0, 100)}
                  timezone={settings.timezone}
                />
                <QuestPagination
                  page={page}
                  hasNextPage={reminders.length > 100}
                  paramName="reminderPage"
                />
              </div>
            </CardContent>
          </Card>

          <Card
            className="scroll-mt-6 border-border-soft bg-card/75 shadow-panel"
            id="offline-access"
          >
            <CardHeader>
              <div className="flex items-center gap-3">
                <Download aria-hidden="true" className="size-5 text-warning" />
                <div>
                  <CardTitle>Offline access</CardTitle>
                  <CardDescription>
                    Keep recent tasks and queued changes available offline.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="grid gap-4">
                <OfflineStorageControl />
              </div>
            </CardContent>
          </Card>

          <Card className="border-border-soft bg-card/75 shadow-panel xl:col-span-2">
            <CardHeader>
              <div className="flex items-center gap-3">
                <ShieldCheck
                  aria-hidden="true"
                  className="size-5 text-emerald-600"
                />
                <div>
                  <CardTitle>Privacy &amp; Data Centre</CardTitle>
                  <CardDescription>
                    Manage your data inventory, consent preferences, data
                    archives, and statutory rights requests.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div className="flex flex-wrap items-center gap-3">
                <Link
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 font-bold text-white shadow-sm transition-colors hover:bg-emerald-700 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
                  href="/privacy"
                >
                  <ShieldCheck aria-hidden="true" className="size-4" />
                  Open Privacy &amp; Data Centre
                </Link>
                <Link
                  className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-border-soft bg-background px-4 py-2 font-semibold text-system-blue transition-colors hover:bg-system-blue/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-system-blue"
                  href="/terms"
                >
                  <FileText aria-hidden="true" className="size-4" />
                  Terms of Service
                </Link>
                <CookieSettingsButton />
              </div>
            </CardContent>
          </Card>
        </div>
      </section>
    </div>
  )
}
