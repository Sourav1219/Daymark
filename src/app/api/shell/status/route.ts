import { NextResponse } from "next/server"

import { getDatabase } from "@/db/client"
import { requireWorkspaceAccess } from "@/features/authentication/server/authorization"
import { defaultTimezone } from "@/features/reminders/domain/timezone"
import { findActiveTimerSessionRecord } from "@/features/timer/repositories/timer-repository"
import { countMissedToday } from "@/features/today/queries/home-query"
import { getAuthorizedWorkspaceSummary } from "@/features/workspaces/application/get-workspace-summary"
import { enforceRateLimit } from "@/lib/rate-limit/rate-limiter"
import type { ShellStatus } from "@/components/shell/shell-status"

export const dynamic = "force-dynamic"

const responseHeaders = {
  "Cache-Control": "private, no-cache, max-age=0",
  Vary: "Cookie",
}

/**
 * What the bottom bar signals on every page: a dot on Tasks while today has
 * missed tasks, and a ring on Timer while a focus session runs. Small and
 * polled, so the bar stays current as you move between pages.
 */
export async function GET(request: Request) {
  const access = await requireWorkspaceAccess()
  const limit = await enforceRateLimit({
    headers: request.headers,
    policy: "shellStatus",
    userId: access.userId,
  })
  if (limit && !limit.success) {
    return NextResponse.json(
      { message: "Checking too often." },
      { headers: responseHeaders, status: 429 },
    )
  }

  const database = getDatabase()
  const now = new Date()
  const workspace = await getAuthorizedWorkspaceSummary(access, database)
  if (!workspace) {
    return NextResponse.json(
      { message: "Workspace not found." },
      { headers: responseHeaders, status: 404 },
    )
  }
  const [missedToday, session] = await Promise.all([
    countMissedToday(access, workspace.timezone ?? defaultTimezone, now),
    findActiveTimerSessionRecord(database, access),
  ])

  const body: ShellStatus = {
    missedToday,
    serverNow: now.toISOString(),
    timer:
      session && (session.status === "running" || session.status === "paused")
        ? {
            accumulatedMs: session.accumulatedMs,
            durationMinutes: session.durationMinutes,
            id: session.id,
            lastStartedAt: session.lastStartedAt?.toISOString() ?? null,
            mode: session.mode,
            status: session.status,
          }
        : null,
  }
  return NextResponse.json(body, { headers: responseHeaders })
}
