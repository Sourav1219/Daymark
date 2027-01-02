import {
  Bell,
  ChevronLeft,
  ChevronRight,
  Cookie,
  FileText,
  Globe,
  Info,
  LogOut,
  MessageCircleMore,
  MessageSquareWarning,
  MonitorSmartphone,
  Pencil,
  ShieldCheck,
} from "lucide-react"
import type { ReactNode } from "react"

import "@/app/styles/profile-redesign.css"

import { SkeletonLine } from "@/components/system/skeleton-line"
import { ProfileHeading } from "./profile-heading"

function Row({
  icon,
  sub,
  title,
  value,
}: Readonly<{
  icon: ReactNode
  sub?: string
  title: string
  value?: boolean
}>) {
  return (
    <li>
      <span className="pf-row">
        <span className="pf-row__icon">{icon}</span>
        <span className="pf-row__copy">
          <strong>{title}</strong>
          {sub ? <small>{sub}</small> : null}
        </span>
        {value ? (
          <span className="pf-row__value">
            <SkeletonLine width="4rem" />
          </span>
        ) : null}
        <ChevronRight className="pf-chevron" />
      </span>
    </li>
  )
}

function Group({
  children,
  title,
  tone,
}: Readonly<{
  children: ReactNode
  title: string
  tone?: "mint" | "lavender"
}>) {
  return (
    <section className="pf-group" data-tone={tone}>
      <h2>{title}</h2>
      <ul className="pf-card pf-list">{children}</ul>
    </section>
  )
}

/**
 * Profile while it loads, built from the page's own elements: the rows and
 * their words are fixed, so they show as they are; only you (photo, name,
 * email, joined) and the values on the right wait as bars.
 */
export function ProfileLoadingState() {
  return (
    <div
      aria-label="Loading Profile"
      className="pf exact-route-loading"
      role="status"
    >
      <span className="sr-only">Loading Profile</span>
      <ProfileHeading loading />
      <div aria-hidden="true" style={{ display: "contents" }}>
        <section className="pf-card pf-me">
          <span className="pf-me__avatar">
            <span className="pf-me__photo skeleton-fill" />
          </span>
          <span className="pf-me__open">
            <span className="pf-me__copy">
              <strong>
                <SkeletonLine width="9rem" />
              </strong>
              <span className="pf-me__email">
                <SkeletonLine width="11rem" />
              </span>
              <small>
                <SkeletonLine width="7rem" />
              </small>
            </span>
            <span className="pf-edit" aria-hidden="true">
              <Pencil size={15} />
            </span>
          </span>
        </section>

        <Group title="Preferences">
          <Row icon={<Globe />} title="Time zone" value />
          <Row
            icon={<Bell />}
            sub="Task reminders and alerts"
            title="Notifications"
          />
        </Group>
        <Group title="Privacy & security" tone="mint">
          <Row icon={<MonitorSmartphone />} title="Devices" value />
          <Row icon={<ShieldCheck />} title="Data & consent" />
          <Row icon={<Cookie />} title="Cookie preferences" value />
        </Group>
        <Group title="Help" tone="lavender">
          <Row icon={<MessageSquareWarning />} title="Report a problem" />
          <Row icon={<MessageCircleMore />} title="Contact us" />
          <Row icon={<Info />} title="About Traketo" />
          <Row icon={<ShieldCheck />} title="Privacy" />
          <Row icon={<FileText />} title="Terms of Service" />
        </Group>
        <span className="pf-card pf-signout">
          <LogOut />
          Sign out
        </span>
        <p className="pf-foot">Traketo · Private to you</p>
      </div>
    </div>
  )
}

/** Data & consent while it loads. */
export function ProfileDataLoadingState() {
  return (
    <div
      aria-label="Loading Data & consent"
      className="pf pf-data exact-route-loading"
      role="status"
    >
      <span className="sr-only">Loading Data &amp; consent</span>
      <header className="pf-back">
        <span aria-hidden="true" className="pf-back__link">
          <ChevronLeft />
        </span>
        <h1>Data &amp; consent</h1>
      </header>
      {[
        { title: "Preferences", height: "9rem" },
        { title: "Account data", height: "5rem" },
        { title: "Reset or delete", height: "9rem" },
      ].map(({ title, height }) => (
        <section aria-hidden="true" className="pf-group" key={title}>
          <h2>{title}</h2>
          <span
            className="pf-card skeleton-fill"
            style={{
              display: "block",
              height,
            }}
          />
        </section>
      ))}
    </div>
  )
}
