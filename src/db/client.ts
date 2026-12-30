import "server-only"

import { sql } from "drizzle-orm"
import { drizzle } from "drizzle-orm/postgres-js"
import postgres from "postgres"

import { databaseTls } from "./database-tls"
import * as schema from "@/db/schema"
import { isLoopbackE2ETestEnvironment } from "@/lib/env/schema"
import { readServerEnv } from "@/lib/env/server"

type PostgresClient = ReturnType<typeof postgres>

function shouldVerifyDatabaseTls(
  env: ReturnType<typeof readServerEnv>,
): boolean {
  return env.NODE_ENV === "production" && !isLoopbackE2ETestEnvironment(env)
}

function createPostgresClient(databaseUrl: string, verifyTls: boolean) {
  const keepDevelopmentConnectionsWarm = process.env.NODE_ENV === "development"

  return postgres(databaseUrl, {
    connect_timeout: 10,
    // The development database may be several network regions away. Keep its
    // connections warm so a normal pause in local testing does not repeatedly
    // pay the full TLS + pooler handshake before the next interaction.
    idle_timeout: keepDevelopmentConnectionsWarm ? 10 * 60 : 20,
    // The URL targets Supabase's transaction pooler. A tiny bounded pool keeps
    // background timer polling from serialising every page query behind it,
    // while remaining conservative for serverless function instances. In
    // development every query crosses regions, so a page's parallel queries
    // (about ten for Home) get enough connections to run in a single round
    // trip instead of queueing in waves.
    max: keepDevelopmentConnectionsWarm ? 12 : 3,
    max_lifetime: keepDevelopmentConnectionsWarm ? 30 * 60 : 60,
    prepare: false,
    ...(verifyTls ? { ssl: databaseTls(databaseUrl) } : {}),
  })
}

export function createDatabase(
  databaseUrl: string,
  verifyTls = process.env.NODE_ENV === "production",
) {
  const client = createPostgresClient(databaseUrl, verifyTls)

  return drizzle(client, { schema })
}

export type Database = ReturnType<typeof createDatabase>
type DatabaseTransaction = Parameters<Parameters<Database["transaction"]>[0]>[0]
export type DatabaseExecutor = Database | DatabaseTransaction

/**
 * Runs `scope` inside a transaction that stamps the verified access context
 * into session-local settings (`app.user_id`, `app.workspace_id`). These
 * settings are the hook PostgreSQL row-level security policies use for
 * defense in depth: once policies are enabled, a query that reaches the
 * database without this context can only see rows it explicitly owns. The
 * values are transaction-local, so pooled connections never leak context
 * between requests.
 */
export async function withTenantContext<T>(
  database: Database,
  access: Readonly<{ userId: string; workspaceId: string }>,
  scope: (transaction: DatabaseTransaction) => Promise<T>,
): Promise<T> {
  return database.transaction(async (transaction) => {
    await transaction.execute(sql`
      select set_config('app.user_id', ${access.userId}, true),
             set_config('app.workspace_id', ${access.workspaceId}, true)
    `)

    return scope(transaction)
  })
}

type SharedDatabase = { client: PostgresClient; database: Database }

// In development the module can be evaluated again on hot reload. Keeping the
// pool on globalThis reuses its warm connections instead of opening a second
// pool and leaving the first one holding pooler slots until it times out.
const sharedDatabaseKey = Symbol.for("traketo.database")
const globalDatabase = globalThis as typeof globalThis & {
  [sharedDatabaseKey]?: SharedDatabase
}

let shared: SharedDatabase | undefined =
  process.env.NODE_ENV === "development"
    ? globalDatabase[sharedDatabaseKey]
    : undefined

export function getDatabase(): Database {
  const env = readServerEnv()
  if (!shared) {
    const client = createPostgresClient(
      env.DATABASE_URL,
      shouldVerifyDatabaseTls(env),
    )
    shared = { client, database: drizzle(client, { schema }) }
    if (process.env.NODE_ENV === "development") {
      globalDatabase[sharedDatabaseKey] = shared
    }
  }

  return shared.database
}

const databaseProbeTimeoutMilliseconds = 8_000

async function probeDatabase(candidate: Database): Promise<void> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      candidate.execute(sql`SELECT 1`),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(
          () => reject(new Error("Database liveness probe timed out")),
          databaseProbeTimeoutMilliseconds,
        )
      }),
    ])
  } finally {
    if (timeout) clearTimeout(timeout)
  }
}

/**
 * Authentication requests use an isolated connection because a serverless
 * instance can be frozen between requests, leaving a pooled TCP socket stale.
 * The preflight follows Supabase's guidance and the client is always closed
 * before the request finishes, so concurrent auth requests cannot recycle one
 * another's active connection.
 */
export async function withHealthyDatabase<T>(
  scope: (database: Database) => Promise<T>,
): Promise<T> {
  const env = readServerEnv()
  let lastError: unknown

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const client = createPostgresClient(
      env.DATABASE_URL,
      shouldVerifyDatabaseTls(env),
    )
    const candidate = drizzle(client, { schema })

    try {
      await probeDatabase(candidate)
    } catch (error) {
      lastError = error
      await client.end({ timeout: 0 })
      continue
    }

    try {
      return await scope(candidate)
    } finally {
      await client.end({ timeout: 1 })
    }
  }

  throw lastError
}
