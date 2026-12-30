export const registrationTermsVersion = "2026-08-28"
export const registrationPrivacyNoticeVersion = "2026-08-28"
export const registrationAgeRequirementVersion = "2026-09-10"

/**
 * Renders a legal document version ("2026-08-28") as the "28 Aug 2026" shown in
 * page headers, so the displayed effective date can never drift from the
 * version recorded when a user accepts the document.
 */
export function formatLegalVersionDate(version: string): string {
  const [year, month, day] = version.split("-").map(Number)
  const monthName = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ][(month ?? 1) - 1]
  return `${day} ${monthName} ${year}`
}

export const termsEffectiveDate = formatLegalVersionDate(
  registrationTermsVersion,
)
export const privacyEffectiveDate = formatLegalVersionDate(
  registrationPrivacyNoticeVersion,
)

export const registrationAcceptanceHeaderName =
  "x-traketo-registration-acceptance"
export const registrationAcceptanceCookieName =
  "traketo_registration_acceptance"

export type RegistrationSource = "email" | "google"

export type RegistrationAcceptance = Readonly<{
  acceptedAt: Date
  ageRequirementVersion: string
  privacyNoticeVersion: string
  source: RegistrationSource
  termsVersion: string
}>
