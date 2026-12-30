// @vitest-environment node

import { randomUUID } from "node:crypto"

import { eq } from "drizzle-orm"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import { createDatabase, type Database } from "@/db/client"
import {
  accounts,
  gates,
  labels,
  questLabels,
  rateLimits,
  sessions,
  tasks,
  userProgression,
  users,
  verifications,
  workspaceMembers,
  workspaces,
} from "@/db/schema"
import { createAuth, type Auth } from "@/features/authentication/server/auth"
import { hashPasswordResetIdentifier } from "@/features/authentication/server/password-reset-identifier"
import type { AuthenticationEmailDelivery } from "@/features/authentication/server/authentication-email-delivery"
import { createRegistrationAcceptanceToken } from "@/features/authentication/server/registration-acceptance"
import { registrationAcceptanceHeaderName } from "@/features/authentication/domain/registration-acceptance"
import { provisionPersonalWorkspace } from "@/features/workspaces/application/provision-personal-workspace"
import {
  findPersonalWorkspaceAccess,
  findWorkspaceAccess,
  getWorkspaceSummary,
} from "@/features/workspaces/infrastructure/workspace-access-repository"
import type { ServerEnv } from "@/lib/env/schema"
import { clearReminderFixtures } from "@/test/clear-reminder-fixtures"

const testDatabaseUrl = process.env.TEST_DATABASE_URL
const integrationAuthSecret = "integration-test-secret-at-least-32-characters"
const integrationDescribe = testDatabaseUrl
  ? describe.sequential
  : describe.skip

integrationDescribe("authentication and workspace integration", () => {
  let auth: Auth
  let database: Database
  const passwordResetUrls: string[] = []
  const verificationCodes: string[] = []

  beforeAll(() => {
    if (!testDatabaseUrl) {
      throw new Error("TEST_DATABASE_URL is required for integration tests")
    }

    database = createDatabase(testDatabaseUrl)
    const env: ServerEnv = {
      BETTER_AUTH_SECRET: integrationAuthSecret,
      BETTER_AUTH_URL: "https://questly.test",
      DATABASE_URL: testDatabaseUrl,
      NODE_ENV: "production",
    }
    const emailDelivery: AuthenticationEmailDelivery = {
      sendPasswordReset: async (input) => {
        passwordResetUrls.push(input.url)
      },
      sendVerificationCode: async (input) => {
        verificationCodes.push(input.code)
      },
    }
    auth = createAuth(database, env, emailDelivery)
  })

  function registrationHeaders() {
    return new Headers({
      origin: "https://questly.test",
      [registrationAcceptanceHeaderName]: createRegistrationAcceptanceToken(
        integrationAuthSecret,
        "email",
      ),
    })
  }

  beforeEach(async () => {
    await clearReminderFixtures(database)
    await database.delete(rateLimits)
    await database.delete(verifications)
    await database.delete(questLabels)
    await database.delete(tasks)
    await database.delete(labels)
    await database.delete(gates)
    await database.delete(workspaces)
    await database.delete(users)
    passwordResetUrls.length = 0
    verificationCodes.length = 0
  })

  afterAll(async () => {
    if (database) {
      await database.$client.end({ timeout: 2 })
    }
  })

  function standalone(email: string, password: string) {
    return createAuth(
      database,
      {
        BETTER_AUTH_SECRET: integrationAuthSecret,
        BETTER_AUTH_URL: "https://questly.test",
        DATABASE_URL: testDatabaseUrl ?? "",
        NODE_ENV: "production",
      },
      {
        sendVerificationCode: async () => {},
        sendPasswordReset: async () => {},
      },
      { email, password },
    )
  }

  it("does not activate an unverified password through code-only verification", async () => {
    const email = "pending@example.test"
    const headers = registrationHeaders()
    await auth.api.signUpEmail({
      body: { name: "Pending", email, password: "pending-password-only" },
      headers,
    })
    await expect(
      auth.api.verifyEmailOTP({
        body: { email, otp: verificationCodes.at(-1) ?? "" },
        headers,
      }),
    ).rejects.toThrow()
    const [pending] = await database
      .select()
      .from(users)
      .where(eq(users.email, email))
    expect(pending?.emailVerified).toBe(false)
    expect(await database.select().from(sessions)).toHaveLength(0)
  })

  it("binds standalone verification to the owner's password and leaves a verified password untouched", async () => {
    const email = "standalone@example.test"
    const headers = registrationHeaders()
    const original = "original-unverified-password"
    const chosen = "owner-chosen-password"
    await auth.api.signUpEmail({
      body: { name: "Pending", email, password: original },
      headers,
    })
    const [before] = await database
      .select()
      .from(users)
      .where(eq(users.email, email))
    const otp = verificationCodes.at(-1) ?? ""
    const confirm = standalone(email, chosen)
    const wrong = otp === "000000" ? "111111" : "000000"
    await expect(
      confirm.api.verifyEmailOTP({ body: { email, otp: wrong }, headers }),
    ).rejects.toThrow()
    const [pending] = await database
      .select()
      .from(users)
      .where(eq(users.email, email))
    expect(pending?.emailVerified).toBe(false)
    await confirm.api.verifyEmailOTP({ body: { email, otp }, headers })
    const [after] = await database
      .select()
      .from(users)
      .where(eq(users.email, email))
    expect(after).toMatchObject({
      emailVerified: true,
      name: "Pending",
      termsAcceptedAt: before?.termsAcceptedAt,
      privacyNoticeAcknowledgedAt: before?.privacyNoticeAcknowledgedAt,
    })
    const login = (password: string) =>
      auth.api.signInEmail({ body: { email, password }, headers })
    await expect(login(original)).rejects.toMatchObject({ statusCode: 401 })
    await expect(login(chosen)).resolves.toMatchObject({ user: { email } })
    await auth.api.sendVerificationOTP({
      body: { email, type: "email-verification" },
      headers,
    })
    await standalone(email, "unrelated-password").api.verifyEmailOTP({
      body: { email, otp: verificationCodes.at(-1) ?? "" },
      headers,
    })
    await expect(login("unrelated-password")).rejects.toMatchObject({
      statusCode: 401,
    })
    await expect(login(chosen)).resolves.toMatchObject({ user: { email } })
  })

  it("requires email verification and creates a session after a valid OTP", async () => {
    const registration = await auth.api.signUpEmail({
      body: {
        email: "ada@example.com",
        name: "Ada Lovelace",
        password: "correct-horse-battery-staple",
      },
      headers: registrationHeaders(),
      returnHeaders: true,
    })
    const setCookie = registration.headers.get("set-cookie") ?? ""

    expect(setCookie).not.toContain("session_token")
    expect(verificationCodes).toHaveLength(1)

    const [acceptance] = await database
      .select({
        ageConfirmedAt: users.ageConfirmedAt,
        ageRequirementVersion: users.ageRequirementVersion,
        privacyNoticeAcknowledgedAt: users.privacyNoticeAcknowledgedAt,
        privacyNoticeVersion: users.privacyNoticeVersion,
        termsAcceptedAt: users.termsAcceptedAt,
        termsVersion: users.termsVersion,
      })
      .from(users)
      .where(eq(users.id, registration.response.user.id))
      .limit(1)
    expect(acceptance).toMatchObject({
      ageConfirmedAt: expect.any(Date),
      ageRequirementVersion: "2026-09-10",
      privacyNoticeAcknowledgedAt: expect.any(Date),
      privacyNoticeVersion: "2026-08-28",
      termsAcceptedAt: expect.any(Date),
      termsVersion: "2026-08-28",
    })

    const access = await findPersonalWorkspaceAccess(
      database,
      registration.response.user.id,
    )
    expect(access).toMatchObject({
      role: "owner",
      userId: registration.response.user.id,
    })

    const workspace = access
      ? await getWorkspaceSummary(database, access)
      : null
    expect(workspace).toMatchObject({
      name: "Ada's Workspace",
      timezone: "UTC",
    })

    await expect(
      auth.api.signInEmail({
        body: {
          email: "ada@example.com",
          password: "correct-horse-battery-staple",
        },
        headers: new Headers({ origin: "https://questly.test" }),
      }),
    ).rejects.toMatchObject({ statusCode: 403 })

    const verification = await standalone(
      "ada@example.com",
      "correct-horse-battery-staple",
    ).api.verifyEmailOTP({
      body: {
        email: "ada@example.com",
        // The rejected sign-in above deliberately issues a fresh code for the
        // unverified account. Only that latest code should remain valid.
        otp: verificationCodes.at(-1) ?? "",
      },
      headers: new Headers({ origin: "https://questly.test" }),
      returnHeaders: true,
    })
    expect(verification.response.token).toBeTruthy()
    expect(verification.headers.get("set-cookie")).toContain(
      "__Secure-questly.session_token=",
    )
    expect(verification.headers.get("set-cookie")).toMatch(/HttpOnly/i)
    expect(verification.headers.get("set-cookie")).toMatch(/Secure/i)
    expect(verification.headers.get("set-cookie")).toMatch(/SameSite=Lax/i)

    await auth.api.requestPasswordReset({
      body: { email: "ada@example.com", redirectTo: "/reset-password" },
      headers: new Headers({ origin: "https://questly.test" }),
    })
    expect(passwordResetUrls).toHaveLength(1)
    const resetToken = new URL(passwordResetUrls[0] ?? "").searchParams.get(
      "token",
    )
    expect(resetToken).toBeTruthy()
    const resetIdentifier = `reset-password:${resetToken}`
    const resetRecords = await database.select().from(verifications)
    expect(resetRecords).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          identifier: hashPasswordResetIdentifier(resetIdentifier),
        }),
      ]),
    )
    expect(
      resetRecords.some(({ identifier }) => identifier === resetIdentifier),
    ).toBe(false)
    await auth.api.resetPassword({
      body: {
        newPassword: "a-different-secure-password",
        token: resetToken ?? "",
      },
      headers: new Headers({ origin: "https://questly.test" }),
    })
    await expect(database.select().from(sessions)).resolves.toHaveLength(0)
    await expect(
      auth.api.resetPassword({
        body: {
          newPassword: "another-secure-password",
          token: resetToken ?? "",
        },
        headers: new Headers({ origin: "https://questly.test" }),
      }),
    ).rejects.toMatchObject({ statusCode: 400 })
  })

  it("uses only the verified registration credentials when registration is repeated", async () => {
    const email = "repeated@example.com"
    const first = { email, name: "First", password: "first-credential-only" }
    const owner = { email, name: "Owner", password: "owner-selected-secret" }
    const headers = registrationHeaders()
    await auth.api.signUpEmail({ body: first, headers })
    const confirm = createAuth(
      database,
      {
        BETTER_AUTH_SECRET: integrationAuthSecret,
        BETTER_AUTH_URL: "https://questly.test",
        DATABASE_URL: testDatabaseUrl ?? "",
        NODE_ENV: "production",
      },
      {
        sendVerificationCode: async () => {},
        sendPasswordReset: async () => {},
      },
      owner,
    )
    await confirm.api.verifyEmailOTP({
      body: { email, otp: verificationCodes.at(-1) ?? "" },
      headers,
    })
    await expect(
      auth.api.signInEmail({
        body: { email, password: first.password },
        headers,
      }),
    ).rejects.toMatchObject({ statusCode: 401 })
    const session = await auth.api.signInEmail({
      body: { email, password: owner.password },
      headers,
    })
    expect(session.user.name).toBe("Owner")
    const [saved] = await database
      .select()
      .from(users)
      .where(eq(users.email, email))
    expect(saved).toMatchObject({
      emailVerified: true,
      ageRequirementVersion: "2026-09-10",
      privacyNoticeVersion: "2026-08-28",
      termsVersion: "2026-08-28",
    })
  })

  it("keeps personal workspace provisioning idempotent", async () => {
    const userId = randomUUID()
    await database.insert(users).values({
      email: "grace@example.com",
      id: userId,
      name: "Grace Hopper",
    })

    const firstId = await provisionPersonalWorkspace(database, {
      id: userId,
      name: "Grace Hopper",
    })
    const secondId = await provisionPersonalWorkspace(database, {
      id: userId,
      name: "Grace Hopper",
    })

    expect(secondId).toBe(firstId)
    expect(
      await database
        .select()
        .from(workspaces)
        .where(eq(workspaces.ownerUserId, userId)),
    ).toHaveLength(1)
    expect(
      await database
        .select()
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, userId)),
    ).toHaveLength(1)
    expect(
      await database
        .select()
        .from(userProgression)
        .where(eq(userProgression.userId, userId)),
    ).toHaveLength(1)
  })

  it("allows membership and denies cross-workspace access", async () => {
    const firstUserId = randomUUID()
    const secondUserId = randomUUID()
    await database.insert(users).values([
      { email: "first@example.com", id: firstUserId, name: "First User" },
      { email: "second@example.com", id: secondUserId, name: "Second User" },
    ])
    const firstWorkspaceId = await provisionPersonalWorkspace(database, {
      id: firstUserId,
      name: "First User",
    })
    const secondWorkspaceId = await provisionPersonalWorkspace(database, {
      id: secondUserId,
      name: "Second User",
    })

    await expect(
      findWorkspaceAccess(database, {
        userId: firstUserId,
        workspaceId: firstWorkspaceId,
      }),
    ).resolves.toMatchObject({ role: "owner" })
    await expect(
      findWorkspaceAccess(database, {
        userId: firstUserId,
        workspaceId: secondWorkspaceId,
      }),
    ).resolves.toBeNull()
  })

  it("uses database-backed credential and session records", async () => {
    await auth.api.signUpEmail({
      body: {
        email: "records@example.com",
        name: "Records User",
        password: "correct-horse-battery-staple",
      },
      headers: registrationHeaders(),
    })

    await expect(database.select().from(accounts)).resolves.toHaveLength(1)
    await expect(database.select().from(sessions)).resolves.toHaveLength(0)
  })

  it("does not duplicate the shared action limiter in Better Auth", async () => {
    const response = await auth.handler(
      new Request("https://questly.test/api/auth/sign-in/email", {
        body: JSON.stringify({
          email: "missing@example.com",
          password: "incorrect-password",
        }),
        headers: {
          "content-type": "application/json",
          origin: "https://questly.test",
        },
        method: "POST",
      }),
    )

    expect(response.status).toBe(401)
    await expect(database.select().from(rateLimits)).resolves.toEqual([])
  })
})
