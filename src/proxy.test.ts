// @vitest-environment node

import { NextRequest } from "next/server"
import { unstable_doesMiddlewareMatch } from "next/experimental/testing/server"
import { describe, expect, it } from "vitest"

import { buildContentSecurityPolicy, config, proxy } from "./proxy"

describe("protected route proxy", () => {
  it.each([
    "/",
    "/app",
    "/app/workspaces/example",
    "/today",
    "/quests/example",
    "/settings/privacy-data",
    "/sign-in",
    "/signin",
    "/sign-up",
    "/signup",
    "/login",
    "/register",
    "/welcome",
    "/verify-email",
    "/forgot-password",
    "/contact",
  ])("runs on dynamic application route %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(true)
  })

  it.each([
    "/about",
    "/privacy",
    "/terms",
    "/wp-admin/install.php",
    "/ads.txt",
    "/api/session/ping",
    "/_next/static/chunk.js",
  ])("bypasses the proxy for static or unknown route %s", (url) => {
    expect(unstable_doesMiddlewareMatch({ config, url })).toBe(false)
  })

  it("keeps private pages closed while offline sign-out awaits revocation", () => {
    const response = proxy(
      new NextRequest("https://questly.test/today", {
        headers: {
          cookie: "questly.session_token=fake; traketo_logout_pending=1",
        },
      }),
    )
    expect(response.headers.get("location")).toBe(
      "https://questly.test/sign-out",
    )
  })

  it("redirects a request without a session cookie", () => {
    const response = proxy(
      new NextRequest("https://questly.test/app/workspaces/example?q=1"),
    )

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe(
      "https://questly.test/sign-in?next=%2Fapp%2Fworkspaces%2Fexample%3Fq%3D1",
    )
  })

  it.each(["/unauthorized", "/session-expired"])(
    "redirects the legacy %s path to the real sign-out page",
    (pathname) => {
      const response = proxy(
        new NextRequest(`https://questly.test${pathname}?next=%2Fprofile`),
      )

      expect(response.status).toBe(307)
      expect(response.headers.get("location")).toBe(
        "https://questly.test/sign-out?next=%2Fprofile&reason=expired",
      )
    },
  )

  it("protects the Phase 3 shell routes", () => {
    const response = proxy(
      new NextRequest("https://questly.test/today?view=compact"),
    )

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe(
      "https://questly.test/sign-in?next=%2Ftoday%3Fview%3Dcompact",
    )
  })

  it.each(["/trash", "/profile/data"])(
    "sends signed-out visitors from %s to sign-in",
    (pathname) => {
      const response = proxy(new NextRequest(`https://questly.test${pathname}`))

      expect(response.status).toBe(307)
      expect(response.headers.get("location")).toBe(
        `https://questly.test/sign-in?next=${encodeURIComponent(pathname)}`,
      )
    },
  )

  it("allows unauthenticated visitors to reach the contact support page", () => {
    const response = proxy(
      new NextRequest("https://questly.test/contact?topic=account"),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-next")).toBe("1")
  })

  it("allows a cookie-bearing request through to authoritative server auth", () => {
    const response = proxy(
      new NextRequest("https://questly.test/app", {
        headers: {
          cookie: "__Secure-questly.session_token=opaque-token",
        },
      }),
    )

    expect(response.status).toBe(200)
    expect(response.headers.get("x-middleware-next")).toBe("1")
  })

  it("redirects an authenticated root request directly to /today", () => {
    const response = proxy(
      new NextRequest("https://questly.test/", {
        headers: {
          cookie: "__Secure-questly.session_token=opaque-token",
        },
      }),
    )

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe("https://questly.test/today")
  })

  it("redirects a localhost root request to /sign-in to show the welcome page even with a cookie", () => {
    const response = proxy(
      new NextRequest("http://localhost:3000/", {
        headers: {
          cookie: "questly.session_token=opaque-token",
        },
      }),
    )

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/sign-in",
    )
  })

  it("redirects an unauthenticated root request directly to /sign-in", () => {
    const response = proxy(new NextRequest("https://questly.test/"))

    expect(response.status).toBe(307)
    expect(response.headers.get("location")).toBe(
      "https://questly.test/sign-in",
    )
  })

  it("adds a strict nonce-based CSP to rendered pages", () => {
    const response = proxy(new NextRequest("https://questly.test/sign-in"))
    const csp = response.headers.get("content-security-policy")

    expect(csp).toMatch(
      /script-src 'self' 'nonce-[^']+' https:\/\/challenges\.cloudflare\.com 'unsafe-eval'/,
    )
    expect(csp).toContain("style-src 'self' 'unsafe-inline'")
    expect(csp).toContain(
      "connect-src 'self' https://challenges.cloudflare.com https://*.ingest.sentry.io https://*.ingest.us.sentry.io",
    )
    expect(csp).not.toContain("strict-dynamic")
  })

  it("replaces malformed caller-supplied request ids", () => {
    const response = proxy(
      new NextRequest("https://questly.test/sign-in", {
        headers: { "x-request-id": "not valid because it contains spaces" },
      }),
    )

    expect(response.headers.get("x-request-id")).toMatch(/^req_[\w-]{36}$/u)
  })

  it("allows only the configured R2 account for direct browser uploads", () => {
    const csp = buildContentSecurityPolicy("nonce-value", {
      development: false,
      r2AccountId: "1234567890abcdef1234567890abcdef",
    })

    expect(csp).toContain(
      "https://*.1234567890abcdef1234567890abcdef.r2.cloudflarestorage.com",
    )
    expect(csp).toContain("style-src 'self' 'unsafe-inline'")
    expect(csp).toContain("style-src-attr 'unsafe-inline'")
    expect(csp).not.toContain("strict-dynamic")
    expect(csp).not.toContain("'unsafe-eval'")
  })
})
