import { ArrowLeft } from "lucide-react"

import { LoadingPlaceholder } from "@/components/system/loading-placeholder"
import { TermsExperience } from "@/features/terms/ui/terms-experience"
import { BackButton } from "@/components/ui/back-button"

export function ContactLoadingState() {
  return (
    <div className="app-stage contact-shell">
      <div className="device-frame contact-frame" id="app-device-viewport">
        <main
          aria-label="Loading Contact us"
          className="report-page contact-page exact-route-loading"
          id="main-content"
          role="status"
          tabIndex={0}
        >
          <span className="sr-only">Loading Contact us</span>
          <header>
            <BackButton
              aria-label="Back"
              className="report-page__back"
              fallbackHref="/sign-in"
            >
              <ArrowLeft size={20} />
            </BackButton>
            <h1>Contact us</h1>
          </header>
          <div aria-hidden="true" className="contact-form">
            <div className="report-page__topics">
              {Array.from({ length: 6 }, (_, i) => (
                <LoadingPlaceholder className="exact-loading__input" key={i} />
              ))}
            </div>
            <LoadingPlaceholder className="exact-loading__input" />
            <LoadingPlaceholder className="exact-loading__input" />
            <LoadingPlaceholder className="h-28 w-full rounded-2xl" />
            <LoadingPlaceholder className="exact-loading__management-submit" />
          </div>
        </main>
      </div>
    </div>
  )
}

export function AboutLoadingState() {
  return (
    <div className="app-stage about-shell">
      <div className="device-frame about-frame" id="app-device-viewport">
        <main
          aria-label="Loading About Traketo"
          className="about-page exact-route-loading"
          id="main-content"
          role="status"
          tabIndex={0}
        >
          <span className="sr-only">Loading About Traketo</span>
          <header>
            <BackButton
              aria-label="Back"
              className="about-back-btn"
              fallbackHref="/sign-in"
            >
              <ArrowLeft size={20} aria-hidden="true" />
            </BackButton>
            <h1>About Traketo</h1>
          </header>
          <LoadingPlaceholder className="h-36 w-full shrink-0 rounded-3xl" />
          <div aria-hidden="true" className="about-features-section">
            <LoadingPlaceholder className="h-64 w-full rounded-3xl" />
          </div>
        </main>
      </div>
    </div>
  )
}

export function TermsLoadingState() {
  return <TermsExperience loading />
}
