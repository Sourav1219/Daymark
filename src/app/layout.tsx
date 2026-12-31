import { appearanceScript } from "@/components/system/appearance"
import { AppearanceProvider } from "@/components/system/appearance-provider"
import { LogoutBoundary } from "@/features/offline/components/logout-boundary"
import { SerwistProvider } from "@serwist/turbopack/react"
import type { Metadata, Viewport } from "next"
import { cookies, headers } from "next/headers"
import Script from "next/script"
import type { ReactNode } from "react"

import "./globals.css"
import { Baloo_2, Nunito } from "next/font/google"
import { DevServiceWorkerCleanup } from "@/components/system/dev-service-worker-cleanup"
import { LayoutInspectorGate } from "@/components/system/layout-inspector-gate"
import { WebVitalsReporter } from "@/components/system/web-vitals-reporter"
import {
  cookieConsentName,
  parseCookieConsent,
} from "@/features/privacy/domain/cookie-consent"
import { CookieConsentProvider } from "@/features/privacy/ui/cookie-consent-provider"
import { cn } from "@/lib/utils"

// Rounded, friendly display + UI faces used by the redesigned auth surfaces.
// Exposed as CSS variables so the public surfaces can use them without blocking
// initial rendering on a font download.
const baloo = Baloo_2({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-baloo",
})
const nunito = Nunito({
  display: "swap",
  subsets: ["latin"],
  variable: "--font-nunito",
})

export const metadata: Metadata = {
  metadataBase: new URL("https://traketo.com"),
  applicationName: "Traketo",
  appleWebApp: {
    capable: true,
    startupImage: "/splash/traketo-splash-portrait.png",
    statusBarStyle: "default",
    title: "Traketo",
  },
  title: {
    default: "Traketo",
    template: "%s | Traketo",
  },
  description:
    "A calm, private space to turn your intentions into finished tasks.",
  formatDetection: { email: false, telephone: false },
  icons: { apple: "/icons/apple-touch-icon.png", icon: "/favicon.ico" },
  openGraph: {
    description:
      "A calm, private space to turn your intentions into finished tasks.",
    images: [
      {
        alt: "Traketo — a calm space to turn intentions into finished tasks",
        height: 512,
        url: "/icons/traketo-icon-512.png",
        width: 512,
      },
    ],
    siteName: "Traketo",
    title: "Traketo",
    type: "website",
  },
  twitter: {
    card: "summary",
    description:
      "A calm, private space to turn your intentions into finished tasks.",
    images: ["/icons/traketo-icon-512.png"],
    title: "Traketo",
  },
}

export const viewport: Viewport = {
  colorScheme: "light dark",
  initialScale: 1,
  themeColor: "#eaf1fe",
  width: "device-width",
}

type RootLayoutProps = Readonly<{
  children: ReactNode
}>

export default async function RootLayout({ children }: RootLayoutProps) {
  const [requestHeaders, cookieStore] = await Promise.all([
    headers(),
    cookies(),
  ])
  const requestNonce = requestHeaders.get("x-nonce") ?? undefined
  const initialConsent = parseCookieConsent(
    cookieStore.get(cookieConsentName)?.value,
  )

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn("font-sans", baloo.variable, nunito.variable)}
    >
      <head>
        <script
          nonce={requestNonce}
          dangerouslySetInnerHTML={{ __html: appearanceScript }}
        />
      </head>
      <body>
        <AppearanceProvider>
          <WebVitalsReporter />
          <CookieConsentProvider initialConsent={initialConsent}>
            {process.env.NODE_ENV !== "production" ? (
              <Script
                nonce={requestNonce}
                src="/dev-cache-cleanup.js"
                strategy="beforeInteractive"
              />
            ) : null}
            {process.env.NODE_ENV !== "production" ? (
              <DevServiceWorkerCleanup />
            ) : null}
            {/* Press D in development to measure elements. */}
            <LayoutInspectorGate />
            <SerwistProvider
              disable={process.env.NODE_ENV !== "production"}
              options={{ scope: "/", updateViaCache: "none" }}
              swUrl="/serwist/sw.js"
            >
              <LogoutBoundary>{children}</LogoutBoundary>
            </SerwistProvider>
          </CookieConsentProvider>
        </AppearanceProvider>
      </body>
    </html>
  )
}
