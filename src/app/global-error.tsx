"use client"

import * as Sentry from "@sentry/nextjs"
import { useEffect, useLayoutEffect } from "react"
import { appearanceKey, systemDarkQuery } from "@/components/system/appearance"
import { hasPreferenceStorageConsent } from "@/features/privacy/client/optional-browser-storage"

import { BrandLockup } from "@/components/brand/traketo-brand"

import "./globals.css"

type GlobalErrorProps = Readonly<{
  error: Error & { digest?: string }
  reset: () => void
  retry?: () => void
}>

export default function GlobalError({ error, reset, retry }: GlobalErrorProps) {
  const recover = retry ?? reset

  // Global errors replace the root layout, including the appearance provider.
  useLayoutEffect(() => {
    const root = document.documentElement
    let preference = root.dataset.appearance
    try {
      if (!preference && hasPreferenceStorageConsent())
        preference = localStorage.getItem(appearanceKey) ?? undefined
    } catch {
      // Device settings also work when browser storage is blocked.
    }
    const dark =
      preference === "dark" ||
      (preference !== "light" &&
        window.matchMedia?.(systemDarkQuery).matches === true)
    root.classList.toggle("dark", dark)
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute("content", dark ? "#101010" : "#eaf1fe")
  }, [])

  useEffect(() => {
    Sentry.captureException(error)
  }, [error])

  return (
    <html className="recovery-document" lang="en">
      <head>
        <title>Traketo needs a moment</title>
        <meta
          content="width=device-width, initial-scale=1, viewport-fit=cover"
          name="viewport"
        />
        <meta content="#101010" name="theme-color" />
      </head>
      <body className="recovery-body">
        <main className="app-stage recovery-stage" role="alert">
          <section
            aria-labelledby="recovery-title"
            className="device-frame recovery-frame"
          >
            <header className="device-header recovery-header">
              <BrandLockup className="recovery-brand-name" size={30} />
              <span className="recovery-status">Interrupted</span>
            </header>

            <div className="recovery-content">
              <div aria-hidden="true" className="recovery-icon">
                <span>!</span>
              </div>
              <p className="recovery-eyebrow">Connection interrupted</p>
              <h1 id="recovery-title">Traketo needs a moment.</h1>
              <p className="recovery-description">
                The app couldn’t finish loading. Your saved tasks are still
                safe, and a quick retry usually gets everything moving again.
              </p>

              <div className="recovery-actions">
                <button
                  className="recovery-button recovery-button-primary"
                  onClick={recover}
                  type="button"
                >
                  Try again
                </button>
                <button
                  className="recovery-button recovery-button-secondary"
                  onClick={() => window.location.reload()}
                  type="button"
                >
                  Reload app
                </button>
              </div>

              <p className="recovery-hint">
                If this keeps happening, check your connection and try once
                more.
              </p>
            </div>
          </section>
        </main>
      </body>
    </html>
  )
}
