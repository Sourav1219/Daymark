"use client"

import type { Route } from "next"

import Link from "next/link"
import {
  ArrowLeft,
  CheckSquare,
  Clock3,
  Repeat,
  ShieldCheck,
  UsersRound,
  CloudOff,
} from "lucide-react"

import { WelcomeAvatar } from "@/features/authentication/ui/welcome-avatar"
import { BackButton } from "@/components/ui/back-button"
import { useLegalBackHref } from "@/components/legal/legal-shell-context"

const coreFeatures = [
  {
    icon: CheckSquare,
    title: "Daily tasks",
    description: "Pick what to do today.",
  },
  {
    icon: Clock3,
    title: "Focus timer",
    description: "Set aside time for one task.",
  },
  {
    icon: Repeat,
    title: "Reminders",
    description: "Get reminders for upcoming tasks.",
  },
  {
    icon: UsersRound,
    title: "Shared study",
    description: "Join friends in a study room.",
  },
  {
    icon: CloudOff,
    title: "Offline access",
    description: "View saved tasks offline.",
  },
  {
    icon: ShieldCheck,
    title: "Privacy",
    description: "We never sell your personal data.",
  },
] as const

export function AboutContent() {
  const backHref = useLegalBackHref()

  return (
    <div className="app-stage about-shell">
      <div className="device-frame about-frame" id="app-device-viewport">
        <main className="about-page" id="main-content" tabIndex={0}>
          <header>
            <BackButton
              aria-label="Back"
              className="about-back-btn"
              fallbackHref={backHref as Route}
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </BackButton>
            <h1>About Traketo</h1>
          </header>

          <section className="about-intro">
            <div>
              <h2>A calmer way to make progress.</h2>
              <p>
                Plan your day, focus on one task at a time and see how far
                you’ve come.
              </p>
            </div>
            <WelcomeAvatar alt="Traketo fox illustration" />
          </section>

          <section
            aria-label="Core features"
            className="about-features-section"
          >
            <ul>
              {coreFeatures.map(({ icon: Icon, title, description }) => (
                <li key={title}>
                  <h3>
                    <Icon size={17} aria-hidden="true" />
                    {title}
                  </h3>
                  <p>{description}</p>
                </li>
              ))}
            </ul>
          </section>

          <nav aria-label="Site navigation" className="about-footer-nav">
            <Link href="/sign-up">Get started</Link>
            <Link href="/contact">Contact us</Link>
            <Link href="/terms">Terms</Link>
            <Link href="/privacy">Privacy</Link>
          </nav>
          <p className="about-credits">
            <a
              href="https://www.figma.com/community/file/1166831539721848736"
              rel="noreferrer"
              target="_blank"
            >
              Solar
            </a>{" "}
            icons by 480 Design, licensed under{" "}
            <a
              href="https://creativecommons.org/licenses/by/4.0/"
              rel="noreferrer"
              target="_blank"
            >
              CC BY 4.0
            </a>
            .
          </p>
        </main>
      </div>
    </div>
  )
}
