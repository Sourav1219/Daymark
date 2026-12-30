import "server-only"

import { APIError } from "better-auth/api"
import { hashPassword } from "better-auth/crypto"
import { and, eq } from "drizzle-orm"
import { betterAuth } from "better-auth"
import { drizzleAdapter } from "better-auth/adapters/drizzle"
import { nextCookies } from "better-auth/next-js"
import { captcha, emailOTP } from "better-auth/plugins"

import type { Database } from "@/db/client"
import { getDatabase, withHealthyDatabase } from "@/db/client"
import * as schema from "@/db/schema"
import { AUTH_COOKIE_PREFIX } from "@/features/authentication/config"
import {
  registrationAgeRequirementVersion,
  registrationPrivacyNoticeVersion,
  registrationTermsVersion,
  registrationAcceptanceCookieName,
} from "@/features/authentication/domain/registration-acceptance"
import {
  createAuthenticationEmailDelivery,
  deliverAuthenticationEmail,
  type AuthenticationEmailDelivery,
} from "@/features/authentication/server/authentication-email-delivery"
import {
  readRegistrationAcceptance,
  registrationAcceptanceUserFields,
} from "@/features/authentication/server/registration-acceptance"
import {
  hashPasswordResetIdentifier,
  passwordResetIdentifierPrefix,
} from "@/features/authentication/server/password-reset-identifier"
import { provisionPersonalWorkspace } from "@/features/workspaces/application/provision-personal-workspace"
import { readServerEnv } from "@/lib/env/server"
import {
  googleAuthEnvFromServerEnv,
  isLoopbackE2ETestEnvironment,
  type ServerEnv,
} from "@/lib/env/schema"
import {
  publishRealtimeEvent,
  userSessionRealtimeChannel,
} from "@/lib/realtime/realtime-events"

function passwordResetUrl(env: ServerEnv, token: string): string {
  const url = new URL("/reset-password", env.BETTER_AUTH_URL)
  url.searchParams.set("token", token)
  return url.toString()
}

type VerifiedRegistration = Readonly<{
  email: string
  name?: string
  password: string
}>

export function createAuth(
  database: Database,
  env: ServerEnv,
  emailDelivery: AuthenticationEmailDelivery = createAuthenticationEmailDelivery(
    env,
  ),
  registration?: VerifiedRegistration,
) {
  const secureCookies = env.NODE_ENV === "production"
  const minPasswordLength = env.NODE_ENV === "development" ? 8 : 12
  const googleAuth = googleAuthEnvFromServerEnv(env)
  const e2eTestMode = isLoopbackE2ETestEnvironment(env)
  const e2eVerificationCode = e2eTestMode ? "481516" : null
  const turnstileSecret = e2eTestMode ? undefined : env.TURNSTILE_SECRET_KEY

  const authentication = betterAuth({
    appName: "Traketo",
    baseURL: env.BETTER_AUTH_URL,
    secret: env.BETTER_AUTH_SECRET,
    database: drizzleAdapter(database, {
      provider: "pg",
      schema,
      usePlural: true,
    }),
    user: {
      additionalFields: {
        ageConfirmedAt: {
          input: false,
          required: false,
          returned: false,
          type: "date",
        },
        ageRequirementVersion: {
          input: false,
          required: false,
          returned: false,
          type: "string",
        },
        privacyNoticeAcknowledgedAt: {
          input: false,
          required: false,
          returned: false,
          type: "date",
        },
        privacyNoticeVersion: {
          input: false,
          required: false,
          returned: false,
          type: "string",
        },
        termsAcceptedAt: {
          input: false,
          required: false,
          returned: false,
          type: "date",
        },
        termsVersion: {
          input: false,
          required: false,
          returned: false,
          type: "string",
        },
      },
    },
    databaseHooks: {
      session: {
        create: {
          after: async (session) => {
            await publishRealtimeEvent(
              userSessionRealtimeChannel(session.userId),
              { kind: "created", sessionId: session.id },
            )
          },
        },
        delete: {
          after: async (session) => {
            await publishRealtimeEvent(
              userSessionRealtimeChannel(session.userId),
              { kind: "deleted", sessionId: session.id },
            )
          },
        },
      },
      user: {
        create: {
          before: async (user, context) => {
            const source =
              context?.path === "/sign-up/email"
                ? "email"
                : context?.path?.startsWith("/callback/")
                  ? "google"
                  : null
            if (!source) return

            const acceptance = readRegistrationAcceptance(
              context?.headers,
              env.BETTER_AUTH_SECRET,
              source,
            )
            if (!acceptance) return false

            return {
              data: {
                ...user,
                ...registrationAcceptanceUserFields(acceptance),
              },
            }
          },
          after: async (user, context) => {
            await provisionPersonalWorkspace(database, user)
            if (context?.path?.startsWith("/callback/")) {
              context.setCookie(registrationAcceptanceCookieName, "", {
                httpOnly: true,
                maxAge: 0,
                path: "/",
                sameSite: "lax",
                secure: secureCookies,
              })
            }
          },
        },
      },
    },
    emailAndPassword: {
      // Registration returns the same generic response for new and existing
      // addresses, so it must not expose success by creating a session.
      autoSignIn: false,
      enabled: true,
      maxPasswordLength: 128,
      minPasswordLength,
      requireEmailVerification: true,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: 60 * 60,
      sendResetPassword: async ({ token, user }) => {
        await deliverAuthenticationEmail(() =>
          emailDelivery.sendPasswordReset({
            recipientEmail: user.email,
            recipientName: user.name,
            url: passwordResetUrl(env, token),
          }),
        )
      },
    },
    emailVerification: {
      // OTP verification is the final proof of account ownership. Create the
      // session here so a newly verified user can enter the app immediately.
      autoSignInAfterVerification: true,
      // Better Auth consumes the code before this hook. Never replace a verified credential.
      beforeEmailVerification: async (user) => {
        if (user.emailVerified) return
        // A bare verification request must never activate the password
        // supplied before the mailbox owner proved control of this address.
        if (!registration || registration.email !== user.email) {
          throw new APIError("BAD_REQUEST", {
            message: "Choose a password to finish email verification.",
          })
        }
        const password = await hashPassword(registration.password)
        await database.transaction(async (tx) => {
          const now = new Date()
          // Only the full registration form collected a new name and consent.
          const registrationFields = registration.name
            ? {
                name: registration.name,
                ...registrationAcceptanceUserFields({
                  acceptedAt: now,
                  source: "email",
                  ageRequirementVersion: registrationAgeRequirementVersion,
                  privacyNoticeVersion: registrationPrivacyNoticeVersion,
                  termsVersion: registrationTermsVersion,
                }),
              }
            : {}
          const [claimed] = await tx
            .update(schema.users)
            .set({
              ...registrationFields,
              emailVerified: true,
              updatedAt: now,
            })
            .where(
              and(
                eq(schema.users.id, user.id),
                eq(schema.users.email, registration.email),
                eq(schema.users.emailVerified, false),
              ),
            )
            .returning({ id: schema.users.id })
          if (!claimed) throw new Error("Registration already resolved")
          const [credential] = await tx
            .update(schema.accounts)
            .set({ password, updatedAt: now })
            .where(
              and(
                eq(schema.accounts.userId, user.id),
                eq(schema.accounts.providerId, "credential"),
              ),
            )
            .returning({ id: schema.accounts.id })
          if (!credential)
            throw new Error("Registration credential unavailable")
          await tx
            .delete(schema.sessions)
            .where(eq(schema.sessions.userId, user.id))
        })
      },
      sendOnSignIn: true,
      sendOnSignUp: true,
    },
    verification: {
      storeIdentifier: {
        default: "plain",
        overrides: {
          [passwordResetIdentifierPrefix]: {
            hash: async (identifier) => hashPasswordResetIdentifier(identifier),
          },
        },
      },
    },
    account: {
      // Provider credentials grant access outside Traketo. Better Auth can
      // transparently read legacy plaintext values while encrypting every new
      // or refreshed OAuth token with AES-256-GCM.
      encryptOAuthTokens: true,
      accountLinking: {
        allowDifferentEmails: false,
        enabled: true,
        requireLocalEmailVerified: true,
      },
    },
    ...(googleAuth
      ? {
          socialProviders: {
            google: {
              clientId: googleAuth.clientId,
              clientSecret: googleAuth.clientSecret,
              disableImplicitSignUp: true,
              prompt: "select_account" as const,
            },
          },
        }
      : {}),
    // Authentication entry points are protected by the shared Upstash limiter.
    // Keeping Better Auth's duplicate database limiter disabled avoids an
    // additional rate_limits query on every request through Supavisor.
    rateLimit: { enabled: false },
    session: {
      // Better Auth may cache its browser session response. Server-side
      // authorization and the session ping bypass it for revocation checks.
      cookieCache: { enabled: true, maxAge: 60 },
      expiresIn: 60 * 60 * 24 * 7,
      updateAge: 60 * 60 * 24,
    },
    trustedOrigins: [
      env.BETTER_AUTH_URL,
      "traketo://auth/callback",
      "daymark://auth/callback",
      "capacitor://localhost",
    ],
    advanced: {
      cookiePrefix: AUTH_COOKIE_PREFIX,
      database: { generateId: "uuid" },
      defaultCookieAttributes: {
        httpOnly: true,
        path: "/",
        sameSite: "lax",
        secure: secureCookies,
      },
      useSecureCookies: secureCookies,
    },
    // Keep this plugin last so auth API calls made by Server Actions can set
    // the response cookie through Next.js.
    plugins: [
      ...(turnstileSecret
        ? [
            captcha({
              expectedAction: "authentication",
              provider: "cloudflare-turnstile",
              secretKey: turnstileSecret,
            }),
          ]
        : []),
      emailOTP({
        allowedAttempts: 5,
        changeEmail: { enabled: true },
        expiresIn: 10 * 60,
        ...(e2eVerificationCode
          ? { generateOTP: () => e2eVerificationCode }
          : {}),
        otpLength: 6,
        overrideDefaultEmailVerification: true,
        sendVerificationOTP: async ({ email, otp, type }) => {
          if (type !== "email-verification" && type !== "change-email") return
          await deliverAuthenticationEmail(() =>
            emailDelivery.sendVerificationCode({
              code: otp,
              purpose: type,
              recipientEmail: email,
            }),
          )
        },
        storeOTP: "hashed",
      }),
      nextCookies(),
    ],
  })

  return authentication
}

export type Auth = ReturnType<typeof createAuth>

let auth: Auth | undefined
let authDatabase: Database | undefined

export function getAuth(): Auth {
  const database = getDatabase()
  if (!auth || authDatabase !== database) {
    auth = createAuth(database, readServerEnv())
    authDatabase = database
  }

  return auth
}

export function withHealthyAuth<T>(
  scope: (auth: Auth, database: Database) => Promise<T>,
  registration?: VerifiedRegistration,
) {
  const env = readServerEnv()
  return withHealthyDatabase((database) =>
    scope(createAuth(database, env, undefined, registration), database),
  )
}
