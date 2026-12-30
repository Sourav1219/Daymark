import "server-only"

import { createHash } from "node:crypto"
import { Ratelimit } from "@upstash/ratelimit"
import { Redis } from "@upstash/redis"

import { readServerEnv } from "@/lib/env/server"
import { logger } from "@/lib/observability/logger"
import { observeRateLimitHit } from "@/lib/observability/metrics"

const policies = {
  account: { requests: 10, window: "60 s" },
  attachment: { requests: 20, window: "60 s" },
  attachmentUpload: { requests: 8, window: "60 s" },
  default: { requests: 60, window: "60 s" },
  groupPoll: { requests: 40, window: "60 s" },
  groupStudyCreate: { requests: 5, window: "60 s" },
  groupStudyJoin: { requests: 10, window: "60 s" },
  offlineMutation: { requests: 30, window: "60 s" },
  pushSubscription: { requests: 10, window: "60 s" },
  shellStatus: { requests: 30, window: "60 s" },
  timerHeartbeat: { requests: 6, window: "60 s" },
  timerStart: { requests: 20, window: "60 s" },
} as const satisfies Record<
  string,
  { requests: number; window: Parameters<typeof Ratelimit.slidingWindow>[1] }
>

export type RateLimitPolicy = keyof typeof policies
export type RateLimitResult = Awaited<ReturnType<Ratelimit["limit"]>>

/**
 * Policies that stay strict when the rate-limit backend is unavailable.
 *
 * These guard credential attacks and billable storage writes, where admitting
 * an unmetered request is worse than refusing it. Everything else degrades to
 * "allow" with a log: failing closed on every policy meant a brief Redis
 * outage took down sign-in and every task mutation at the same time.
 */
const failClosedPolicies = new Set<RateLimitPolicy>([
  "account",
  "attachmentUpload",
])

let redis: Redis | undefined
const limiters = new Map<string, Ratelimit>()

function getRedis(): Redis | null {
  if (
    process.env.NODE_ENV !== "production" &&
    (!process.env.UPSTASH_REDIS_REST_URL ||
      !process.env.UPSTASH_REDIS_REST_TOKEN)
  ) {
    return null
  }
  const env = readServerEnv()
  if (!env.UPSTASH_REDIS_REST_URL || !env.UPSTASH_REDIS_REST_TOKEN) {
    // The environment schema makes this impossible in production. Local and
    // test environments intentionally remain usable without external Redis.
    return null
  }

  redis ??= new Redis({
    url: env.UPSTASH_REDIS_REST_URL,
    token: env.UPSTASH_REDIS_REST_TOKEN,
  })
  return redis
}

function limiter(policy: RateLimitPolicy, scope: "ip" | "user") {
  const client = getRedis()
  if (!client) return null

  const key = `${policy}:${scope}`
  let instance = limiters.get(key)
  if (!instance) {
    const rule = policies[policy]
    instance = new Ratelimit({
      analytics: false,
      limiter: Ratelimit.slidingWindow(rule.requests, rule.window),
      prefix: `traketo:rl:${policy}:${scope}`,
      redis: client,
    })
    limiters.set(key, instance)
  }
  return instance
}

/**
 * Resolves the rate-limit identity for one request.
 *
 * `x-vercel-forwarded-for` is stamped by the platform edge and cannot be
 * spoofed by clients. The generic forwarded headers are only honored when the
 * operator explicitly vouches for a trusted reverse proxy via
 * TRUST_FORWARDED_IP_HEADERS; otherwise every untrusted caller shares the
 * "unknown" bucket, which fails closed instead of letting an attacker rotate
 * spoofed headers across fresh limit windows.
 */
export function clientIp(requestHeaders: Headers): string {
  const platformIp = requestHeaders
    .get("x-vercel-forwarded-for")
    ?.split(",")[0]
    ?.trim()
  if (platformIp) return platformIp

  if (readServerEnv().TRUST_FORWARDED_IP_HEADERS === true) {
    const forwardedIp =
      requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ||
      requestHeaders.get("x-real-ip")?.trim()
    if (forwardedIp) return forwardedIp
  }

  return "unknown"
}

function getClientSignature(headers: Headers): string {
  const ua = headers.get("user-agent") ?? ""
  const lang = headers.get("accept-language") ?? ""
  const enc = headers.get("accept-encoding") ?? ""
  const raw = `${ua}:${lang}:${enc}`
  if (!raw.trim()) {
    return "anonymous"
  }
  return createHash("sha256").update(raw).digest("hex").slice(0, 16)
}

export async function enforceRateLimit(
  input: Readonly<{
    headers: Headers
    policy: RateLimitPolicy
    userId?: string
  }>,
): Promise<RateLimitResult | null> {
  const ip = clientIp(input.headers)
  const isUnknownIp = ip === "unknown"
  const rateLimitKey = isUnknownIp
    ? `unknown:${getClientSignature(input.headers)}`
    : ip

  // If the client IP is genuinely known, check the IP bucket.
  // When the IP is "unknown" but an identity/userId is provided, meter against the user/identity
  // bucket to prevent the shared "unknown" IP bucket from causing a global Denial of Service for all users.
  const checkIp = !isUnknownIp || !input.userId

  const checks = [
    checkIp ? limiter(input.policy, "ip")?.limit(rateLimitKey) : undefined,
    input.userId
      ? limiter(input.policy, "user")?.limit(input.userId)
      : undefined,
  ].filter((check): check is Promise<RateLimitResult> => Boolean(check))

  if (checks.length === 0) return null

  // Charge both distributed counters.
  const results = await Promise.allSettled(checks)
  const rejected = results.find(
    (result): result is PromiseRejectedResult => result.status === "rejected",
  )
  if (rejected) {
    if (failClosedPolicies.has(input.policy)) {
      throw rejected.reason
    }

    logger.error(
      "Rate limit backend unavailable; allowing request",
      rejected.reason instanceof Error ? rejected.reason : undefined,
      { policy: input.policy },
    )
    return null
  }

  const strictest = results
    .filter(
      (result): result is PromiseFulfilledResult<RateLimitResult> =>
        result.status === "fulfilled",
    )
    .reduce(
      (strictest, result) => {
        const candidate = result.value
        if (!strictest) return candidate
        if (strictest.success && !candidate.success) return candidate
        if (
          strictest.success === candidate.success &&
          candidate.remaining < strictest.remaining
        ) {
          return candidate
        }
        return strictest
      },
      null as RateLimitResult | null,
    )

  // Observe the request once after both the IP and identity buckets settle.
  // Reporting at this boundary covers every route/action that uses the shared
  // limiter and avoids counting one rejected request twice when both buckets
  // are exhausted.
  if (strictest && !strictest.success) {
    observeRateLimitHit(input.policy)
  }

  return strictest
}
