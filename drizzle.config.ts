import { existsSync, readFileSync } from "node:fs"
import { parseEnv } from "node:util"

import { databaseTls } from "./src/db/database-tls"
import { defineConfig } from "drizzle-kit"

const production = process.env.NODE_ENV === "production"

// drizzle-kit loads .env by itself. In development, let .env.local win over it
// for the database URLs, the same precedence Next.js uses, so migrations target
// the same database `pnpm dev` talks to. A URL passed explicitly on the command
// line (one that differs from .env) is still respected.
if (!production && existsSync(".env.local")) {
  const local = parseEnv(readFileSync(".env.local", "utf8"))
  const base = existsSync(".env") ? parseEnv(readFileSync(".env", "utf8")) : {}
  for (const key of ["DATABASE_URL", "MIGRATION_DATABASE_URL"] as const) {
    const fromEnvFile =
      process.env[key] === undefined || process.env[key] === base[key]
    if (local[key] && fromEnvFile) process.env[key] = local[key]
  }
}
const migrationDatabaseUrl = production
  ? (process.env.MIGRATION_DATABASE_URL ?? "")
  : (process.env.MIGRATION_DATABASE_URL ?? process.env.DATABASE_URL ?? "")

if (production && !migrationDatabaseUrl) {
  throw new Error("MIGRATION_DATABASE_URL is required in production")
}
if (production) {
  const runtimeDatabaseUrl = process.env.DATABASE_URL
  if (!runtimeDatabaseUrl) {
    throw new Error("DATABASE_URL is required in production")
  }
  if (
    new URL(runtimeDatabaseUrl).username ===
    new URL(migrationDatabaseUrl).username
  ) {
    throw new Error(
      "DATABASE_URL and MIGRATION_DATABASE_URL must use different roles",
    )
  }
}

export default defineConfig({
  dialect: "postgresql",
  schema: "./src/db/schema/index.ts",
  out: "./drizzle",
  dbCredentials: {
    url: migrationDatabaseUrl,
    ...(production ? { ssl: databaseTls(migrationDatabaseUrl) } : {}),
  },
  migrations: {
    table: "__drizzle_migrations",
    schema: "public",
  },
  strict: true,
  verbose: true,
})
