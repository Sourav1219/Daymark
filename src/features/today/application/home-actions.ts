"use server"

import { z } from "zod"
import { headers } from "next/headers"
import { requirePersonalWorkspaceReadAccess } from "@/features/authentication/server/authorization"
import { getDailyStudyHistory } from "@/features/timer/queries/timer-query-service"
import { getGateList } from "@/features/gates/queries/gate-query-service"
import { taskTypes } from "@/features/quests/domain/classification"
import { questPriorities } from "@/features/quests/domain/types"
import {
  getHomeFacets,
  getHomePage,
  getHomePages,
  getWeekMarks,
} from "@/features/today/queries/home-query"
import { getUserSettings } from "@/features/reminders/queries/user-settings-query-service"
import { enforceRateLimit } from "@/lib/rate-limit/rate-limiter"

const requestSchema = z
  .object({
    bucket: z.enum(["active", "completed", "missed", "deleted"]),
    date: z.iso.date(),
    offset: z.number().int().min(0).max(100_000),
    filters: z
      .object({
        customType: z.string().trim().max(64).nullable(),
        taskType: z.enum(["any", ...taskTypes]),
        priority: z.enum(["any", ...questPriorities]),
        labelId: z.union([z.literal("any"), z.uuid()]),
        search: z.string().trim().max(160).optional(),
      })
      .strict(),
  })
  .strict()

async function checkHomeRateLimit(userId: string) {
  const limit = await enforceRateLimit({
    headers: await headers(),
    policy: "default",
    userId,
  })
  if (limit && !limit.success) {
    throw new Error(
      "Too many dashboard requests. Please slow down and try again shortly.",
    )
  }
}

export async function loadHomePage(input: z.infer<typeof requestSchema>) {
  const access = await requirePersonalWorkspaceReadAccess()
  await checkHomeRateLimit(access.userId)
  const request = requestSchema.parse(input)
  const settings = await getUserSettings(access)
  return getHomePage(
    access,
    request.bucket,
    request.date,
    settings.timezone,
    request.filters,
    request.offset,
  )
}

export async function loadHomePages(
  input: Omit<z.infer<typeof requestSchema>, "bucket" | "offset">,
) {
  const access = await requirePersonalWorkspaceReadAccess()
  await checkHomeRateLimit(access.userId)
  const request = requestSchema
    .omit({ bucket: true, offset: true })
    .parse(input)
  const settings = await getUserSettings(access)
  return getHomePages(access, request.date, settings.timezone, request.filters)
}

export async function loadHomeFacets() {
  const access = await requirePersonalWorkspaceReadAccess()
  await checkHomeRateLimit(access.userId)
  return getHomeFacets(access)
}

export async function loadNewTaskOptions() {
  const access = await requirePersonalWorkspaceReadAccess()
  await checkHomeRateLimit(access.userId)
  const [facets, gates] = await Promise.all([
    getHomeFacets(access),
    getGateList(access, "active"),
  ])
  return {
    customTypes: facets.types.flatMap((facet) =>
      facet.taskType === "custom" && facet.customType ? [facet.customType] : [],
    ),
    gates: gates.map(({ id, name }) => ({ id, name })),
  }
}

const daySchema = z
  .object({
    date: z.iso.date(),
    labelId: z.union([z.literal("any"), z.uuid()]),
  })
  .strict()

/**
 * One day for Home, when a day is picked in the week strip: its three lists,
 * the type facets and that week's dots, in one call. Home swaps them in
 * place, so changing day never reloads the page.
 */
export async function loadHomeDay(input: z.infer<typeof daySchema>) {
  const access = await requirePersonalWorkspaceReadAccess()
  await checkHomeRateLimit(access.userId)
  const request = daySchema.parse(input)
  const settings = await getUserSettings(access)
  const filters = {
    customType: null,
    labelId: request.labelId,
    priority: "any",
    taskType: "any",
  } as const
  const [{ facets, pages }, weekMarks, history] = await Promise.all([
    getHomePages(access, request.date, settings.timezone, filters),
    getWeekMarks(access, request.date, settings.timezone),
    getDailyStudyHistory(access, settings.timezone, undefined, request.date),
  ])
  return { facets, pages, weekMarks, history }
}
