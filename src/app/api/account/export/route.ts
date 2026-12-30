import { getDatabase } from "@/db/client"
import { accountExportContext } from "@/features/authentication/export/account-export-context"
import { streamAccountExport } from "@/features/authentication/export/account-export-service"
import { requireWorkspaceAccess } from "@/features/authentication/server/authorization"
import { accountRateLimitFailure } from "@/features/authentication/server/account-rate-limit"
import { readServerEnv } from "@/lib/env/server"
import { isTrustedOriginRequest } from "@/lib/http/same-origin"

const headers = {
  "Cache-Control": "private, no-store",
  Vary: "Cookie",
  "X-Content-Type-Options": "nosniff",
}

export async function POST(request: Request) {
  if (
    !isTrustedOriginRequest(request, [
      new URL(readServerEnv().BETTER_AUTH_URL).origin,
    ])
  )
    return new Response(null, { status: 403, headers })
  const access = await requireWorkspaceAccess()
  const { scope, options } = await accountExportContext(access.userId)
  if (
    !options.currentSessionId ||
    new URL(request.url).searchParams.get("scope") !== scope
  )
    return new Response("Session changed. Prepare your export again.", {
      status: 403,
      headers,
    })
  if (await accountRateLimitFailure(access.userId))
    return new Response("Too many requests. Try again later.", {
      status: 429,
      headers,
    })
  const date = new Date().toISOString().slice(0, 10)
  return new Response(
    streamAccountExport(getDatabase(), access, options, request.signal),
    {
      headers: {
        ...headers,
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="traketo-export-${date}.json"`,
      },
    },
  )
}
