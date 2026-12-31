import "server-only"

import {
  and,
  asc,
  desc,
  eq,
  exists,
  gt,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists,
  notInArray,
  or,
  sql,
  type SQL,
} from "drizzle-orm"

import { modernTimezone } from "@/features/reminders/domain/timezone"
import type { DatabaseExecutor } from "@/db/client"
import {
  suggestClassification,
  type TaskClassification,
  type TaskOptionalClassification,
  type TaskType,
} from "@/features/quests/domain/classification"
import {
  type PendingSchedule,
  activityEvents,
  gates,
  labels,
  questLabels,
  tasks,
  userSettings,
  workspaceMembers,
  workspaces,
} from "@/db/schema"
import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { erasePurgedQuestContent } from "./task-retention-repository"
import { maxSubquestDepth } from "@/features/quests/domain/subquest-depth"
import type {
  QuestLabelBadge,
  QuestListKind,
  QuestPriority,
  QuestStatus,
} from "@/features/quests/domain/types"
import { trashRetentionMilliseconds } from "@/features/quests/domain/types"

export type QuestRecord = Partial<TaskClassification> &
  Readonly<{
    id: string
    title: string
    description: string
    status: QuestStatus
    priority: QuestPriority
    position: number
    startAt: Date | null
    dueAt: Date | null
    recurrenceOccurrenceAt: Date | null
    recurrenceRule: string | null
    recurrenceSequence: number | null
    recurrenceSeriesId: string | null
    scheduleTimezone?: string | null
    offlineCreatedAt?: Date | null
    recurrenceTimezone: string | null
    pendingSchedule?: PendingSchedule | null
    createdAt?: Date
    updatedAt?: Date
    offlineMutationId: string | null
    xpReward: number
    completedAt: Date | null
    deletedAt: Date | null
    version: number
    projectId: string | null
    parentTaskId: string | null
  }>

export type QuestListItem = QuestRecord &
  Readonly<{
    gateName: string | null
    subquestCount: number
    totalCount?: number
  }>

export type QuestParentRecord = Readonly<{
  id: string
  parentTaskId: string | null
  title: string
}>

export type QuestOrderRecord = Readonly<{
  id: string
  position: number
  version: number
}>

export type CreateQuestRecord = TaskOptionalClassification &
  Readonly<{
    id?: string
    title: string
    description: string
    priority: QuestPriority
    startAt: Date | null
    dueAt: Date | null
    projectId: string | null
    parentTaskId: string | null
    recurrenceOccurrenceAt: Date | null
    recurrenceRule: string | null
    recurrenceSequence: number | null
    recurrenceSeriesId: string | null
    scheduleTimezone?: string | null
    offlineCreatedAt?: Date | null
    recurrenceTimezone: string | null
    offlineMutationId?: string | null
  }>

export type EditQuestRecord = CreateQuestRecord

export type QuestListSort =
  | "manual"
  | "due-soonest"
  | "due-latest"
  | "priority"
  | "recently-updated"
  | "recently-completed"
  | "recently-deleted"

export type QuestListOptions = Readonly<{
  customType?: string | null
  taskType?: TaskType
  completedAfter?: Date
  completedBefore?: Date
  deletedBefore?: Date
  dayEnd?: Date
  dayStart?: Date
  deletedAfter?: Date
  dueAfter?: Date
  dueBefore?: Date
  dueIsNull?: boolean
  gateId?: string
  includeUnscheduledForDay?: boolean
  labelId?: string
  limit?: number
  noGate?: boolean
  offset?: number
  /** Instant used to derive the read-only lifecycle of elapsed open tasks. */
  now?: Date
  priority?: QuestPriority
  questId?: string
  search?: string | undefined
  searchWords?: readonly string[]
  sort?: QuestListSort
  /** Narrows the active lifecycle: "open", "completed", or "all" (both). */
  status?: QuestStatus | "all"
  withTotal?: boolean
}>

const questSelection = {
  taskType: tasks.taskType,
  customType: tasks.customType,
  typeManual: tasks.typeManual,
  completedAt: tasks.completedAt,
  deletedAt: tasks.deletedAt,
  description: tasks.description,
  dueAt: tasks.dueAt,
  id: tasks.id,
  parentTaskId: tasks.parentTaskId,
  position: tasks.position,
  priority: tasks.priority,
  projectId: tasks.projectId,
  recurrenceOccurrenceAt: tasks.recurrenceOccurrenceAt,
  recurrenceRule: tasks.recurrenceRule,
  recurrenceSequence: tasks.recurrenceSequence,
  recurrenceSeriesId: tasks.recurrenceSeriesId,
  scheduleTimezone: tasks.scheduleTimezone,
  recurrenceTimezone: tasks.recurrenceTimezone,
  offlineMutationId: tasks.offlineMutationId,
  xpReward: tasks.xpReward,
  startAt: tasks.startAt,
  status: tasks.status,
  title: tasks.title,
  version: tasks.version,
}

function effectiveQuestStatus(now: Date) {
  return sql<QuestStatus>`case
    when ${tasks.status} = 'open'
      and ${tasks.dueAt} is not null
      and ${tasks.dueAt} < ${sql.param(now, tasks.dueAt)}
    then 'failed'
    else ${tasks.status}
  end`
}

/**
 * The same lifecycle semantics as `effectiveQuestStatus`, expressed against
 * bare columns so the planner can use an index.
 *
 * Postgres matches indexes on column references, not on the result of a CASE
 * expression, so `eq(effectiveQuestStatus(now), status)` forced a sequential
 * scan of every task in the workspace on each list query. Filtering on
 * `tasks.status` lets `tasks_workspace_status_idx` apply.
 *
 * Kept in sync with `effectiveQuestStatus`, which still drives projections:
 *   open      -> status = 'open' AND (dueAt IS NULL OR dueAt >= now)
 *   failed    -> status = 'failed' OR (status = 'open' AND dueAt < now)
 *   completed -> status = 'completed'
 */
function effectiveStatusPredicate(
  status: QuestStatus,
  now: Date,
): SQL | undefined {
  if (status === "completed") {
    return eq(tasks.status, "completed")
  }

  if (status === "failed") {
    return or(
      eq(tasks.status, "failed"),
      and(
        eq(tasks.status, "open"),
        isNotNull(tasks.dueAt),
        lt(tasks.dueAt, now),
      ),
    )
  }

  return and(
    eq(tasks.status, "open"),
    or(isNull(tasks.dueAt), gte(tasks.dueAt, now)),
  )
}

function lifecyclePredicate(
  kind: QuestListKind,
  options: QuestListOptions,
  now: Date,
) {
  if (kind === "deleted") {
    return and(
      isNotNull(tasks.deletedAt),
      isNull(tasks.purgedAt),
      gte(
        tasks.deletedAt,
        new Date(now.getTime() - trashRetentionMilliseconds),
      ),
    )
  }

  if (kind === "cleared") {
    return and(isNull(tasks.deletedAt), eq(tasks.status, "completed"))
  }

  if (kind === "today") {
    return undefined
  }

  const statusPredicate =
    options.status === "all"
      ? undefined
      : effectiveStatusPredicate(options.status ?? "open", now)

  return and(isNull(tasks.deletedAt), statusPredicate)
}

function escapeSearchTerm(search: string) {
  return search.replace(/[\\%_]/gu, (character) => `\\${character}`)
}

function filterPredicates(
  database: DatabaseExecutor,
  access: AccessContext,
  options: QuestListOptions,
  now: Date,
): Array<SQL | undefined> {
  const predicates: Array<SQL | undefined> = []
  if (options.taskType) predicates.push(eq(tasks.taskType, options.taskType))
  if (options.customType !== undefined) {
    predicates.push(
      options.customType === null
        ? isNull(tasks.customType)
        : eq(tasks.customType, options.customType),
    )
  }
  if (options.completedAfter)
    predicates.push(gte(tasks.completedAt, options.completedAfter))
  if (options.completedBefore)
    predicates.push(lt(tasks.completedAt, options.completedBefore))
  if (options.deletedBefore)
    predicates.push(lt(tasks.deletedAt, options.deletedBefore))

  if (options.priority) {
    predicates.push(eq(tasks.priority, options.priority))
  }

  if (options.gateId) {
    predicates.push(eq(tasks.projectId, options.gateId))
  }

  if (options.noGate) {
    predicates.push(isNull(tasks.projectId))
  }

  if (options.labelId) {
    predicates.push(
      exists(
        database
          .select({ questId: questLabels.questId })
          .from(questLabels)
          .where(
            and(
              eq(questLabels.questId, tasks.id),
              eq(questLabels.labelId, options.labelId),
              eq(questLabels.workspaceId, access.workspaceId),
            ),
          ),
      ),
    )
  }

  if (options.search) {
    const pattern = `%${escapeSearchTerm(options.search)}%`
    predicates.push(
      or(ilike(tasks.title, pattern), ilike(tasks.description, pattern)),
    )
  }
  for (const word of options.searchWords ?? []) {
    const pattern = `%${escapeSearchTerm(word)}%`
    predicates.push(
      or(
        ilike(tasks.title, pattern),
        ilike(tasks.description, pattern),
        ilike(tasks.customType, pattern),
        ilike(tasks.taskType, pattern),
      ),
    )
  }
  if (options.questId) predicates.push(eq(tasks.id, options.questId))

  if (options.dueBefore) {
    predicates.push(
      and(isNotNull(tasks.dueAt), lt(tasks.dueAt, options.dueBefore)),
    )
  }

  if (options.dueAfter) {
    predicates.push(
      and(isNotNull(tasks.dueAt), gte(tasks.dueAt, options.dueAfter)),
    )
  }

  if (options.dueIsNull) {
    predicates.push(isNull(tasks.dueAt))
  }

  if (options.deletedAfter) {
    predicates.push(
      and(
        isNotNull(tasks.deletedAt),
        gte(tasks.deletedAt, options.deletedAfter),
      ),
    )
  }

  if (options.dayStart && options.dayEnd) {
    const scheduledInWindow = or(
      and(
        isNotNull(tasks.startAt),
        lt(tasks.startAt, options.dayEnd),
        or(isNull(tasks.dueAt), gte(tasks.dueAt, options.dayStart)),
      ),
      and(
        isNull(tasks.startAt),
        isNotNull(tasks.dueAt),
        gte(tasks.dueAt, options.dayStart),
        lt(tasks.dueAt, options.dayEnd),
      ),
    )

    predicates.push(
      or(
        and(
          effectiveStatusPredicate("open", now),
          isNull(tasks.deletedAt),
          or(
            scheduledInWindow,
            options.includeUnscheduledForDay
              ? and(isNull(tasks.startAt), isNull(tasks.dueAt))
              : undefined,
          ),
        ),
        and(
          effectiveStatusPredicate("completed", now),
          isNull(tasks.deletedAt),
          isNotNull(tasks.completedAt),
          gte(tasks.completedAt, options.dayStart),
          lt(tasks.completedAt, options.dayEnd),
        ),
        and(
          effectiveStatusPredicate("failed", now),
          isNull(tasks.deletedAt),
          isNotNull(tasks.dueAt),
          gte(tasks.dueAt, options.dayStart),
          lt(tasks.dueAt, options.dayEnd),
        ),
      ),
    )
  }

  return predicates
}

function sortClauses(sort: QuestListSort | undefined): SQL[] {
  switch (sort) {
    case "recently-deleted":
      return [desc(tasks.deletedAt), asc(tasks.id)]
    case "recently-completed":
      return [sql`${tasks.completedAt} desc nulls last`, desc(tasks.updatedAt)]
    case "due-soonest":
      return [
        sql`${tasks.dueAt} asc nulls last`,
        asc(tasks.position),
        desc(tasks.updatedAt),
      ]
    case "due-latest":
      return [
        sql`${tasks.dueAt} desc nulls last`,
        asc(tasks.position),
        desc(tasks.updatedAt),
      ]
    case "priority":
      return [
        sql`case ${tasks.priority} when 'critical' then 0 when 'high' then 1 when 'medium' then 2 else 3 end asc`,
        sql`${tasks.dueAt} asc nulls last`,
        desc(tasks.updatedAt),
      ]
    case "recently-updated":
      return [desc(tasks.updatedAt), asc(tasks.position)]
    default:
      return [asc(tasks.position), asc(tasks.dueAt), desc(tasks.updatedAt)]
  }
}

export async function listQuestTypeFacets(
  database: DatabaseExecutor,
  access: AccessContext,
  kind: QuestListKind,
  options: QuestListOptions,
): Promise<readonly { customType: string | null; taskType: TaskType }[]> {
  const now = options.now ?? new Date()
  const rows = await database
    .selectDistinct({ customType: tasks.customType, taskType: tasks.taskType })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        isNull(tasks.purgedAt),
        lifecyclePredicate(kind, options, now),
        ...filterPredicates(
          database,
          access,
          Object.fromEntries(
            Object.entries(options).filter(
              ([key]) => key !== "taskType" && key !== "customType",
            ),
          ) as QuestListOptions,
          now,
        ),
      ),
    )
  return rows
}

export async function listQuestPriorityFacets(
  database: DatabaseExecutor,
  access: AccessContext,
  kind: QuestListKind,
  options: QuestListOptions,
): Promise<QuestPriority[]> {
  const now = options.now ?? new Date()
  const rows = await database
    .selectDistinct({ priority: tasks.priority })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        isNull(tasks.purgedAt),
        lifecyclePredicate(kind, options, now),
        ...filterPredicates(
          database,
          access,
          Object.fromEntries(
            Object.entries(options).filter(([key]) => key !== "priority"),
          ) as QuestListOptions,
          now,
        ),
      ),
    )
  return rows.map((row) => row.priority)
}

function questIdentityPredicate(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
) {
  return and(eq(tasks.id, questId), eq(tasks.workspaceId, access.workspaceId))
}

export async function createQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  input: CreateQuestRecord,
): Promise<QuestRecord | null> {
  const classification = {
    ...suggestClassification(input.title, input.description),
    ...(input.customType !== undefined ? { customType: input.customType } : {}),
    ...(input.taskType !== undefined
      ? {
          taskType: input.taskType,
          typeManual: input.typeManual ?? true,
        }
      : {}),
  }
  const [created] = await database
    .insert(tasks)
    .select(
      database
        .select({
          id: sql<string>`${input.id ?? sql`gen_random_uuid()`}::uuid`.as("id"),
          workspaceId: sql<string>`${access.workspaceId}::uuid`.as(
            "workspace_id",
          ),
          createdByUserId: sql<string>`${access.userId}::uuid`.as(
            "created_by_user_id",
          ),
          projectId: sql<
            string | null
          >`${sql.param(input.projectId, gates.id)}`.as("project_id"),
          parentTaskId: sql<
            string | null
          >`${sql.param(input.parentTaskId, tasks.id)}`.as("parent_task_id"),
          title: sql<string>`${input.title}::varchar(160)`.as("title"),
          description: sql<string>`${input.description}::text`.as(
            "description",
          ),
          taskType: sql<TaskType>`${classification.taskType}::varchar(32)`.as(
            "task_type",
          ),
          customType: sql<
            string | null
          >`${sql.param(classification.customType ?? null, tasks.customType)}`.as(
            "custom_type",
          ),
          effort: sql<string>`'unset'::varchar(16)`.as("effort"),
          typeManual: sql<boolean>`${classification.typeManual}::boolean`.as(
            "type_manual",
          ),
          effortManual: sql<boolean>`false::boolean`.as("effort_manual"),
          status: sql<QuestStatus>`'open'::varchar(16)`.as("status"),
          priority: sql<QuestPriority>`${input.priority}::varchar(16)`.as(
            "priority",
          ),
          position:
            sql<number>`coalesce((select max("position") from "tasks" where "workspace_id" = ${access.workspaceId}::uuid), -1) + 1`.as(
              "position",
            ),
          startAt:
            sql<Date | null>`${sql.param(input.startAt, tasks.startAt)}`.as(
              "start_at",
            ),
          dueAt: sql<Date | null>`${sql.param(input.dueAt, tasks.dueAt)}`.as(
            "due_at",
          ),
          recurrenceRule: sql<
            string | null
          >`${sql.param(input.recurrenceRule, tasks.recurrenceRule)}`.as(
            "recurrence_rule",
          ),
          scheduleTimezone: sql<
            string | null
          >`${input.scheduleTimezone ?? null}::varchar`.as("schedule_timezone"),
          offlineCreatedAt:
            sql<Date | null>`${input.offlineCreatedAt?.toISOString() ?? null}::timestamptz`.as(
              "offline_created_at",
            ),
          recurrenceTimezone: sql<
            string | null
          >`${sql.param(input.recurrenceTimezone, tasks.recurrenceTimezone)}`.as(
            "recurrence_timezone",
          ),
          recurrenceSeriesId: sql<
            string | null
          >`${sql.param(input.recurrenceSeriesId, tasks.recurrenceSeriesId)}`.as(
            "recurrence_series_id",
          ),
          recurrenceOccurrenceAt:
            sql<Date | null>`${sql.param(input.recurrenceOccurrenceAt, tasks.recurrenceOccurrenceAt)}`.as(
              "recurrence_occurrence_at",
            ),
          recurrenceSequence: sql<
            number | null
          >`${sql.param(input.recurrenceSequence, tasks.recurrenceSequence)}`.as(
            "recurrence_sequence",
          ),
          offlineMutationId: sql<
            string | null
          >`${sql.param(input.offlineMutationId ?? null, tasks.offlineMutationId)}`.as(
            "offline_mutation_id",
          ),
          createdOffline:
            sql<boolean>`${Boolean(input.offlineMutationId)}::boolean`.as(
              "created_offline",
            ),
          xpReward: sql<number>`0::integer`.as("xp_reward"),
          completedAt: sql<Date | null>`null::timestamptz`.as("completed_at"),
          version: sql<number>`1::integer`.as("version"),
          createdAt: sql<Date>`now()`.as("created_at"),
          updatedAt: sql<Date>`now()`.as("updated_at"),
          deletedAt: sql<Date | null>`null::timestamptz`.as("deleted_at"),
          pendingSchedule: sql<PendingSchedule | null>`null::jsonb`.as(
            "pending_schedule",
          ),
          purgedAt: sql<Date | null>`null::timestamptz`.as("purged_at"),
        })
        .from(workspaceMembers)
        .innerJoin(workspaces, eq(workspaces.id, workspaceMembers.workspaceId))
        .where(
          and(
            eq(workspaceMembers.userId, access.userId),
            eq(workspaceMembers.workspaceId, access.workspaceId),
            isNull(workspaceMembers.deletedAt),
            isNull(workspaces.deletedAt),
          ),
        )
        .limit(1),
    )
    .returning(questSelection)

  return created ?? null
}

export async function listQuestRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  kind: QuestListKind,
  options: QuestListOptions = {},
): Promise<readonly QuestListItem[]> {
  const now = options.now ?? new Date()
  const visibleStatus =
    kind === "active" || kind === "today"
      ? effectiveQuestStatus(now)
      : tasks.status
  return database
    .select({
      ...questSelection,
      gateName: gates.name,
      status: visibleStatus,
      ...(options.withTotal
        ? { totalCount: sql<number>`count(*) over ()::integer` }
        : {}),
      subquestCount: sql<number>`(
        select count(*)::integer
        from ${tasks} as child_task
        where child_task.workspace_id = ${access.workspaceId}::uuid
          and child_task.parent_task_id = ${tasks.id}
          and child_task.deleted_at is null
      )`,
    })
    .from(tasks)
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.workspaceId, tasks.workspaceId),
        eq(workspaceMembers.userId, access.userId),
        isNull(workspaceMembers.deletedAt),
      ),
    )
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, tasks.workspaceId), isNull(workspaces.deletedAt)),
    )
    .leftJoin(
      gates,
      and(eq(gates.id, tasks.projectId), isNull(gates.deletedAt)),
    )
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        isNull(tasks.purgedAt),
        lifecyclePredicate(kind, options, now),
        ...filterPredicates(database, access, options, now),
      ),
    )
    .orderBy(...sortClauses(options.sort))
    .limit(options.limit ?? 50)
    .offset(options.offset ?? 0)
}

/**
 * Run under the workspace mutation lock, after the next recurring occurrence
 * has been created. Use the same local-day scope as Today, including missed
 * and unscheduled tasks, regardless of the current search or page.
 */
export async function firstCaughtUpCount(
  database: DatabaseExecutor,
  access: AccessContext,
  now: Date,
  day: { start: Date; end: Date },
) {
  const previous = database
    .select({ id: activityEvents.id })
    .from(activityEvents)
    .where(
      and(
        eq(activityEvents.workspaceId, access.workspaceId),
        eq(activityEvents.actorUserId, access.userId),
        eq(activityEvents.eventType, "quest_completed"),
        gte(activityEvents.occurredAt, day.start),
        lt(activityEvents.occurredAt, day.end),
        sql`${activityEvents.payload} ? 'caughtUpCount'`,
      ),
    )
  const [result] = await database
    .select({ count: sql<number>`count(*)::integer` })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        isNull(tasks.purgedAt),
        notExists(previous),
        ...filterPredicates(
          database,
          access,
          {
            dayStart: day.start,
            dayEnd: day.end,
            includeUnscheduledForDay: true,
          },
          now,
        ),
      ),
    )
    .having(sql`bool_and(${tasks.status} = 'completed')`)
  return result?.count
}

/** How many tasks a list would hold, with the same scope as listQuestRecords. */
export async function countQuestRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  kind: QuestListKind,
  options: QuestListOptions = {},
): Promise<number> {
  const now = options.now ?? new Date()
  const [row] = await database
    .select({ value: sql<number>`count(*)::integer` })
    .from(tasks)
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.workspaceId, tasks.workspaceId),
        eq(workspaceMembers.userId, access.userId),
        isNull(workspaceMembers.deletedAt),
      ),
    )
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, tasks.workspaceId), isNull(workspaces.deletedAt)),
    )
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        isNull(tasks.purgedAt),
        lifecyclePredicate(kind, options, now),
        ...filterPredicates(database, access, options, now),
      ),
    )
  return Number(row?.value ?? 0)
}

export function listQuestParentRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  limit: number,
): Promise<readonly QuestParentRecord[]> {
  return database
    .select({
      id: tasks.id,
      parentTaskId: tasks.parentTaskId,
      title: tasks.title,
    })
    .from(tasks)
    .where(
      and(eq(tasks.workspaceId, access.workspaceId), isNull(tasks.deletedAt)),
    )
    .orderBy(desc(tasks.updatedAt), asc(tasks.title))
    .limit(limit)
}

export function listQuestOrderRecordsForUpdate(
  database: DatabaseExecutor,
  access: AccessContext,
  limit: number,
): Promise<readonly QuestOrderRecord[]> {
  return database
    .select({ id: tasks.id, position: tasks.position, version: tasks.version })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        effectiveStatusPredicate("open", new Date()),
        isNull(tasks.deletedAt),
      ),
    )
    .orderBy(asc(tasks.position), asc(tasks.dueAt), desc(tasks.updatedAt))
    .for("update", { of: tasks })
    .limit(limit)
}

export async function reorderQuestRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  records: readonly (QuestOrderRecord & { nextPosition: number })[],
): Promise<number> {
  if (records.length === 0) {
    return 0
  }

  const values = sql.join(
    records.map(
      ({ id, nextPosition, version }) =>
        sql`(${id}::uuid, ${version}::integer, ${nextPosition}::integer)`,
    ),
    sql`, `,
  )
  const result = await database.execute(sql`
    update ${tasks} as task
    set
      position = requested.position,
      updated_at = now(),
      version = task.version + 1
    from (values ${values}) as requested(id, expected_version, position)
    where task.id = requested.id
      and task.workspace_id = ${access.workspaceId}::uuid
      and task.version = requested.expected_version
      and task.status = 'open'
      and task.deleted_at is null
    returning task.id
  `)

  return result.length
}

export async function findQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  includeDeleted = false,
): Promise<QuestRecord | null> {
  const [quest] = await database
    .select({
      ...questSelection,
      pendingSchedule: tasks.pendingSchedule,
      createdAt: tasks.createdAt,
      updatedAt: tasks.updatedAt,
      offlineCreatedAt: tasks.offlineCreatedAt,
    })
    .from(tasks)
    .where(
      and(
        questIdentityPredicate(database, access, questId),
        isNull(tasks.purgedAt),
        includeDeleted ? undefined : isNull(tasks.deletedAt),
      ),
    )
    .limit(1)

  return quest ?? null
}

export async function findQuestByOfflineMutationId(
  database: DatabaseExecutor,
  access: AccessContext,
  offlineMutationId: string,
): Promise<QuestRecord | null> {
  const [quest] = await database
    .select(questSelection)
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        eq(tasks.offlineMutationId, offlineMutationId),
        isNull(tasks.purgedAt),
      ),
    )
    .limit(1)

  return quest ?? null
}

export async function updateQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  expectedVersion: number,
  changes: Partial<TaskClassification> &
    Readonly<{
      completedAt?: Date | null
      deletedAt?: Date | null
      description?: string
      dueAt?: Date | null
      parentTaskId?: string | null
      priority?: QuestPriority
      projectId?: string | null
      recurrenceOccurrenceAt?: Date | null
      recurrenceRule?: string | null
      recurrenceSequence?: number | null
      recurrenceSeriesId?: string | null
      scheduleTimezone?: string | null
      recurrenceTimezone?: string | null
      offlineMutationId?: string | null
      purgedAt?: Date | null
      xpReward?: number
      startAt?: Date | null
      status?: QuestStatus
      title?: string
    }>,
  lifecycle: "active" | "deleted",
  status?: QuestStatus,
): Promise<QuestRecord | null> {
  const predicates: Array<SQL | undefined> = [
    questIdentityPredicate(database, access, questId),
    eq(tasks.version, expectedVersion),
    lifecycle === "active"
      ? isNull(tasks.deletedAt)
      : isNotNull(tasks.deletedAt),
    isNull(tasks.purgedAt),
    status ? eq(tasks.status, status) : undefined,
  ]
  const [updated] = await database
    .update(tasks)
    .set({
      ...changes,
      ...(changes.deletedAt ||
      changes.purgedAt ||
      changes.recurrenceRule === null ||
      changes.status === "open"
        ? { pendingSchedule: null }
        : {}),
      ...((changes.dueAt !== undefined || changes.startAt !== undefined) &&
      changes.scheduleTimezone === undefined
        ? {
            scheduleTimezone: sql`(select ${userSettings.timezone} from ${userSettings} where ${userSettings.userId}=${access.userId})`,
          }
        : {}),
      updatedAt: new Date(),
      version: sql`${tasks.version} + 1`,
    })
    .where(and(...predicates))
    .returning(questSelection)

  return updated ?? null
}

export function editQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  input: EditQuestRecord & { expectedVersion: number; questId: string },
): Promise<QuestRecord | null> {
  return updateQuestRecord(
    database,
    access,
    input.questId,
    input.expectedVersion,
    {
      ...(input.taskType !== undefined ? { taskType: input.taskType } : {}),
      ...(input.customType !== undefined
        ? { customType: input.customType }
        : {}),
      ...(input.typeManual !== undefined
        ? { typeManual: input.typeManual }
        : {}),
      ...(input.offlineMutationId !== undefined
        ? { offlineMutationId: input.offlineMutationId }
        : {}),
      description: input.description,
      dueAt: input.dueAt,
      parentTaskId: input.parentTaskId,
      priority: input.priority,
      projectId: input.projectId,
      recurrenceOccurrenceAt: input.recurrenceOccurrenceAt,
      recurrenceRule: input.recurrenceRule,
      recurrenceSequence: input.recurrenceSequence,
      recurrenceSeriesId: input.recurrenceSeriesId,
      scheduleTimezone: input.scheduleTimezone ?? null,
      recurrenceTimezone: input.recurrenceTimezone,
      startAt: input.startAt,
      title: input.title,
    },
    "active",
  )
}

export async function createNextRecurringQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  current: QuestRecord,
  next: Readonly<{ at: Date; sequence: number }>,
): Promise<QuestRecord | null> {
  if (
    !current.recurrenceRule ||
    !current.recurrenceTimezone ||
    !current.recurrenceSeriesId ||
    current.recurrenceSequence === null ||
    !current.recurrenceOccurrenceAt
  ) {
    return null
  }

  const shift = next.at.getTime() - current.recurrenceOccurrenceAt.getTime()
  const shifted = (value: Date | null) =>
    value ? new Date(value.getTime() + shift) : null
  const [created] = await database
    .insert(tasks)
    .values({
      createdOffline: false,
      taskType: current.taskType,
      customType: current.customType,
      typeManual: current.typeManual,
      createdByUserId: access.userId,
      description: current.description,
      dueAt: shifted(current.dueAt),
      parentTaskId: current.parentTaskId,
      position: sql`coalesce((select max("position") from "tasks" where "workspace_id" = ${access.workspaceId}::uuid), -1) + 1`,
      priority: current.priority,
      projectId: current.projectId,
      recurrenceOccurrenceAt: next.at,
      recurrenceRule: current.recurrenceRule,
      recurrenceSequence: next.sequence,
      recurrenceSeriesId: current.recurrenceSeriesId,
      scheduleTimezone: current.recurrenceTimezone,
      recurrenceTimezone: current.recurrenceTimezone,
      startAt: shifted(current.startAt),
      title: current.title,
      workspaceId: access.workspaceId,
    })
    .onConflictDoNothing()
    .returning(questSelection)

  if (created) {
    const assignments = await database
      .select({ labelId: questLabels.labelId })
      .from(questLabels)
      .where(
        and(
          eq(questLabels.questId, current.id),
          eq(questLabels.workspaceId, access.workspaceId),
        ),
      )

    if (assignments.length) {
      await database
        .insert(questLabels)
        .values(
          assignments.map(({ labelId }) => ({
            createdByUserId: access.userId,
            labelId,
            questId: created.id,
            workspaceId: access.workspaceId,
          })),
        )
        .onConflictDoNothing()
    }
  }

  return created ?? null
}

// Internal retries must not advance a user's edit version or modification time.
export async function setPendingSchedule(
  database: DatabaseExecutor,
  access: AccessContext,
  id: string,
  pendingSchedule: PendingSchedule | null,
) {
  await database
    .update(tasks)
    .set({ pendingSchedule, updatedAt: sql`${tasks.updatedAt}` })
    .where(and(eq(tasks.id, id), eq(tasks.workspaceId, access.workspaceId)))
}

export function pendingScheduleCandidates(
  database: DatabaseExecutor,
  limit: number,
  owner?: AccessContext,
) {
  return database
    .select({
      id: tasks.id,
      userId: tasks.createdByUserId,
      workspaceId: tasks.workspaceId,
    })
    .from(tasks)
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, tasks.workspaceId), isNull(workspaces.deletedAt)),
    )
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.workspaceId, tasks.workspaceId),
        eq(workspaceMembers.userId, tasks.createdByUserId),
        isNull(workspaceMembers.deletedAt),
      ),
    )
    .where(
      and(
        isNotNull(tasks.pendingSchedule),
        owner
          ? and(
              eq(tasks.workspaceId, owner.workspaceId),
              eq(tasks.createdByUserId, owner.userId),
              sql`${tasks.pendingSchedule}->>'advanceAt' is not null`,
            )
          : undefined,
        isNull(tasks.deletedAt),
        isNull(tasks.purgedAt),
      ),
    )
    .orderBy(sql`${tasks.pendingSchedule}->>'retryAt'`, asc(tasks.id))
    .limit(limit)
}

export async function hasLaterRecurringQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  quest: QuestRecord,
) {
  if (!quest.recurrenceSeriesId || quest.recurrenceSequence === null)
    return false

  const [successor] = await database
    .select({ id: tasks.id })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        eq(tasks.recurrenceSeriesId, quest.recurrenceSeriesId),
        gt(tasks.recurrenceSequence, quest.recurrenceSequence),
      ),
    )
    .limit(1)
  return Boolean(successor)
}

export function completeQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  expectedVersion: number,
  completedAt: Date,
  xpReward: number,
  offlineMutationId?: string,
  previousStatus: "open" | "failed" = "open",
): Promise<QuestRecord | null> {
  return updateQuestRecord(
    database,
    access,
    questId,
    expectedVersion,
    {
      completedAt,
      ...(offlineMutationId ? { offlineMutationId } : {}),
      status: "completed",
      xpReward,
    },
    "active",
    previousStatus,
  )
}

/**
 * Marks an open task as missed. Guarded on "open" so a task completed in the
 * same moment as the sweep is never overwritten.
 */
export function failQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  expectedVersion: number,
): Promise<QuestRecord | null> {
  return updateQuestRecord(
    database,
    access,
    questId,
    expectedVersion,
    { status: "failed" },
    "active",
    "open",
  )
}

/**
 * Open, non-deleted tasks whose due time has already passed. Ordered oldest
 * first so same-day penalties escalate in the order the tasks were missed.
 */
export function listOverdueQuestRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  now: Date,
  limit: number,
): Promise<readonly QuestRecord[]> {
  return database
    .select({
      ...questSelection,
      updatedAt: tasks.updatedAt,
      pendingSchedule: tasks.pendingSchedule,
    })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        eq(tasks.createdByUserId, access.userId),
        eq(tasks.status, "open"),
        isNull(tasks.deletedAt),
        isNotNull(tasks.dueAt),
        lt(tasks.dueAt, now),
      ),
    )
    .orderBy(asc(tasks.dueAt), asc(tasks.position))
    .limit(limit)
}

/**
 * Distinct workspace/owner pairs that currently hold overdue open tasks. Used
 * by the scheduled sweep, which has no AccessContext of its own and must build
 * one per owner so tenancy rules still apply.
 */
function overdueOwners(database: DatabaseExecutor, now: Date) {
  return database
    .select({
      userId: tasks.createdByUserId,
      workspaceId: tasks.workspaceId,
      outstanding: sql<number>`count(*)::int`.as("outstanding"),
      oldest: sql<string>`min(${tasks.dueAt})`.as("oldest"),
    })
    .from(tasks)
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, tasks.workspaceId), isNull(workspaces.deletedAt)),
    )
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.workspaceId, tasks.workspaceId),
        eq(workspaceMembers.userId, tasks.createdByUserId),
        isNull(workspaceMembers.deletedAt),
      ),
    )
    .where(
      and(
        eq(tasks.status, "open"),
        isNull(tasks.deletedAt),
        isNotNull(tasks.dueAt),
        lt(tasks.dueAt, now),
      ),
    )
    .groupBy(tasks.createdByUserId, tasks.workspaceId)
}

export async function overdueBacklog(database: DatabaseExecutor, now: Date) {
  const groups = overdueOwners(database, now).as("overdue")
  const [row] = await database
    .select({
      outstanding: sql<number>`coalesce(sum(${groups.outstanding}),0)::int`,
      oldest: sql<string | null>`min(${groups.oldest})`,
      remainingOwners: sql<number>`count(*)::int`,
    })
    .from(groups)
  return {
    remainingTasks: row?.outstanding ?? 0,
    remainingOwners: row?.remainingOwners ?? 0,
    oldestDeadline: row?.oldest ? new Date(row.oldest).toISOString() : null,
  }
}

export function listOverdueSweepCandidates(
  database: DatabaseExecutor,
  now: Date,
  limit: number,
  visited: string[] = [],
) {
  const groups = overdueOwners(database, now).as("overdue")
  return database
    .select({ userId: groups.userId, workspaceId: groups.workspaceId })
    .from(groups)
    .where(
      visited.length
        ? notInArray(
            sql`${groups.workspaceId}::text || '/' || ${groups.userId}::text`,
            visited,
          )
        : undefined,
    )
    .orderBy(asc(groups.oldest), asc(groups.workspaceId), asc(groups.userId))
    .limit(limit)
}

export function reopenQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  expectedVersion: number,
): Promise<QuestRecord | null> {
  return updateQuestRecord(
    database,
    access,
    questId,
    expectedVersion,
    { completedAt: null, status: "open", xpReward: 0 },
    "active",
    "completed",
  )
}

export function softDeleteQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  expectedVersion: number,
  deletedAt: Date,
): Promise<QuestRecord | null> {
  return updateQuestRecord(
    database,
    access,
    questId,
    expectedVersion,
    { deletedAt },
    "active",
  )
}

function completedDescendants(
  database: DatabaseExecutor,
  access: AccessContext,
  rows: readonly { id: string; status: QuestStatus }[],
) {
  const ids = rows
    .filter((row) => row.status === "completed")
    .map((row) => row.id)
  if (!ids.length) return []
  return database
    .select(questSelection)
    .from(tasks)
    .where(
      and(eq(tasks.workspaceId, access.workspaceId), inArray(tasks.id, ids)),
    )
    .orderBy(asc(tasks.id))
}

export async function softDeleteQuestDescendants(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  deletedAt: Date,
) {
  const deletedAtIso = deletedAt.toISOString()
  const rows = await database.execute<{ id: string; status: QuestStatus }>(sql`
    with recursive descendants(id) as (
      select child.id
      from ${tasks} as child
      where child.workspace_id = ${access.workspaceId}::uuid
        and child.parent_task_id = ${questId}::uuid
        and child.deleted_at is null
      union all
      select child.id
      from ${tasks} as child
      join descendants on child.parent_task_id = descendants.id
      where child.workspace_id = ${access.workspaceId}::uuid
        and child.deleted_at is null
    )
    update ${tasks} as task
    set pending_schedule = null, deleted_at = ${deletedAtIso}::timestamptz, updated_at = ${deletedAtIso}::timestamptz, version = task.version + 1
    where task.id in (select id from descendants)
      and task.workspace_id = ${access.workspaceId}::uuid
    returning task.id, task.status
  `)
  return completedDescendants(database, access, rows)
}

export function restoreQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  expectedVersion: number,
): Promise<QuestRecord | null> {
  return updateQuestRecord(
    database,
    access,
    questId,
    expectedVersion,
    { deletedAt: null },
    "deleted",
  )
}

export async function restoreQuestDescendants(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  deletedAt: Date,
) {
  const deletedAtIso = deletedAt.toISOString()
  const rows = await database.execute<{ id: string; status: QuestStatus }>(sql`
    with recursive descendants(id) as (
      select child.id
      from ${tasks} as child
      where child.workspace_id = ${access.workspaceId}::uuid
        and child.parent_task_id = ${questId}::uuid
        and child.deleted_at = ${deletedAtIso}::timestamptz
        and child.purged_at is null
      union all
      select child.id
      from ${tasks} as child
      join descendants on child.parent_task_id = descendants.id
      where child.workspace_id = ${access.workspaceId}::uuid
        and child.deleted_at = ${deletedAtIso}::timestamptz
        and child.purged_at is null
    )
    update ${tasks} as task
    set deleted_at = null, updated_at = now(), version = task.version + 1
    where task.id in (select id from descendants)
      and task.workspace_id = ${access.workspaceId}::uuid
    returning task.id, task.status
  `)
  return completedDescendants(database, access, rows)
}

export function restoreQuestWithScheduleRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  input: Readonly<{
    dueAt: Date
    expectedVersion: number
    questId: string
    scheduleTimezone: string
    /** Null for "Anytime today". */
    startAt: Date | null
  }>,
): Promise<QuestRecord | null> {
  return updateQuestRecord(
    database,
    access,
    input.questId,
    input.expectedVersion,
    {
      completedAt: null,
      deletedAt: null,
      dueAt: input.dueAt,
      recurrenceOccurrenceAt: null,
      recurrenceRule: null,
      recurrenceSequence: null,
      recurrenceSeriesId: null,
      scheduleTimezone: input.scheduleTimezone ?? null,
      recurrenceTimezone: null,
      startAt: input.startAt,
      status: "open",
      xpReward: 0,
    },
    "deleted",
  )
}

// The version covers every page, including changes that leave the count unchanged.
export async function readTrashSnapshot(
  database: DatabaseExecutor,
  access: AccessContext,
  now: Date,
) {
  const [snapshot] = await database
    .select({
      count: sql<number>`count(*)::int`,
      revision: sql<string>`encode(sha256(convert_to(coalesce(string_agg(
        ${tasks.id}::text || ':' || ${tasks.version}::text, ',' order by ${tasks.id}
      ), ''), 'UTF8')), 'hex')`,
    })
    .from(tasks)
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.workspaceId, tasks.workspaceId),
        eq(workspaceMembers.userId, access.userId),
        isNull(workspaceMembers.deletedAt),
      ),
    )
    .innerJoin(
      workspaces,
      and(eq(workspaces.id, tasks.workspaceId), isNull(workspaces.deletedAt)),
    )
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        lifecyclePredicate("deleted", {}, now),
      ),
    )
  return snapshot!
}

export async function purgeTrashRecords(
  database: DatabaseExecutor,
  access: AccessContext,
  now: Date,
) {
  const result = await database
    .update(tasks)
    .set({ purgedAt: now, updatedAt: now, version: sql`${tasks.version} + 1` })
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        lifecyclePredicate("deleted", {}, now),
      ),
    )
    .returning({ id: tasks.id })
  await erasePurgedQuestContent(
    database,
    result.map((row) => row.id),
    now,
  )
  return result.length
}

export function purgeQuestRecord(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  expectedVersion: number,
  purgedAt: Date,
): Promise<QuestRecord | null> {
  return updateQuestRecord(
    database,
    access,
    questId,
    expectedVersion,
    { purgedAt },
    "deleted",
  )
}

export async function purgeQuestDescendants(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
  deletedAt: Date,
  purgedAt: Date,
): Promise<number> {
  const deletedAtIso = deletedAt.toISOString()
  const purgedAtIso = purgedAt.toISOString()
  const rows = await database.execute<{ id: string }>(sql`
    with recursive descendants(id) as (
      select child.id
      from ${tasks} as child
      where child.workspace_id = ${access.workspaceId}::uuid
        and child.parent_task_id = ${questId}::uuid
        and child.deleted_at = ${deletedAtIso}::timestamptz
        and child.purged_at is null
      union all
      select child.id
      from ${tasks} as child
      join descendants on child.parent_task_id = descendants.id
      where child.workspace_id = ${access.workspaceId}::uuid
        and child.deleted_at = ${deletedAtIso}::timestamptz
        and child.purged_at is null
    )
    update ${tasks} as task
    set purged_at = ${purgedAtIso}::timestamptz, updated_at = ${purgedAtIso}::timestamptz, version = task.version + 1
    where task.id in (select id from descendants)
      and task.workspace_id = ${access.workspaceId}::uuid
      and task.purged_at is null
    returning task.id
  `)
  await erasePurgedQuestContent(
    database,
    [questId, ...rows.map((row) => row.id)],
    purgedAt,
  )
  return rows.length
}

/**
 * Walks the parent chain upward within the workspace, returning ancestor
 * Quest IDs from nearest parent upward. Bounded by the subquest depth
 * policy plus a small safety margin so malformed chains cannot loop.
 */
export async function getQuestAncestorIds(
  database: DatabaseExecutor,
  access: AccessContext,
  questId: string,
): Promise<readonly string[]> {
  const rows = await database.execute(sql`
    with recursive ancestors(id, parent_task_id, depth, path) as (
      select task.id, task.parent_task_id, 0, array[task.id]
      from ${tasks} as task
      where task.id = ${questId}::uuid
        and task.workspace_id = ${access.workspaceId}::uuid
        and task.deleted_at is null
      union all
      select parent.id, parent.parent_task_id, ancestors.depth + 1,
             ancestors.path || parent.id
      from ancestors
      join ${tasks} as parent on parent.id = ancestors.parent_task_id
      where parent.workspace_id = ${access.workspaceId}::uuid
        and parent.deleted_at is null
        and ancestors.depth < ${maxSubquestDepth + 2}
        and not parent.id = any(ancestors.path)
    )
    select id
    from ancestors
    where depth > 0
    order by depth
  `)

  return rows.map((row) => String(row.id))
}

/**
 * Loads label badges for a batch of quests in one indexed query, grouped
 * by quest ID.
 */
export async function getQuestLabelBadges(
  database: DatabaseExecutor,
  access: AccessContext,
  questIds: readonly string[],
): Promise<ReadonlyMap<string, readonly QuestLabelBadge[]>> {
  const grouped = new Map<string, QuestLabelBadge[]>()

  if (questIds.length === 0) {
    return grouped
  }

  const rows = await database
    .select({
      colorToken: labels.colorToken,
      labelId: labels.id,
      name: labels.name,
      questId: questLabels.questId,
    })
    .from(questLabels)
    .innerJoin(labels, eq(labels.id, questLabels.labelId))
    .where(
      and(
        inArray(questLabels.questId, [...questIds]),
        eq(questLabels.workspaceId, access.workspaceId),
        isNull(labels.deletedAt),
      ),
    )
    .orderBy(asc(labels.name))

  for (const row of rows) {
    const existing = grouped.get(row.questId) ?? []
    existing.push({
      colorToken: row.colorToken,
      id: row.labelId,
      name: row.name,
    })
    grouped.set(row.questId, existing)
  }

  return grouped
}

/**
 * Tasks added since `since` (today's start), not counting ones moved to
 * Trash, and the title of the latest: the Tasks page's "2 added today".
 */
export async function summarizeTasksAddedSince(
  database: DatabaseExecutor,
  access: AccessContext,
  since: Date,
): Promise<Readonly<{ count: number; lastTitle: string | null }>> {
  const scope = and(
    eq(tasks.workspaceId, access.workspaceId),
    isNull(tasks.purgedAt),
    isNull(tasks.deletedAt),
    gte(tasks.createdAt, since),
  )
  const [counted, latest] = await Promise.all([
    database
      .select({ value: sql<number>`count(*)::integer` })
      .from(tasks)
      .where(scope),
    database
      .select({ title: tasks.title })
      .from(tasks)
      .where(scope)
      .orderBy(desc(tasks.createdAt))
      .limit(1),
  ])
  return {
    count: Number(counted[0]?.value ?? 0),
    lastTitle: latest[0]?.title ?? null,
  }
}

/** How many tasks went to Trash since `since` and are still there (not
 * restored, not removed for good): Home's "Deleted today" row. */
export async function countTasksDeletedSince(
  database: DatabaseExecutor,
  access: AccessContext,
  since: Date,
): Promise<number> {
  const [counted] = await database
    .select({ value: sql<number>`count(*)::integer` })
    .from(tasks)
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        isNull(tasks.purgedAt),
        gte(tasks.deletedAt, since),
      ),
    )
  return Number(counted?.value ?? 0)
}

/**
 * For a run of days (the week strip): which have tasks, and which have one
 * that was missed. A task belongs to the local day of its due time, else its
 * start time; open tasks with no time at all count toward `today`, where
 * Home shows them. Tasks in Trash don't count.
 *
 * Kept light for every Home load: one round trip, and the week is matched
 * on `due_at` directly (or `start_at` when there is no due time), so the
 * (workspace, due_at) index does the work instead of a scan of all tasks.
 */
export async function summarizeTaskDays(
  database: DatabaseExecutor,
  access: AccessContext,
  input: Readonly<{
    from: Date
    now: Date
    timezone: string
    to: Date
    today: string
  }>,
): Promise<ReadonlyMap<string, Readonly<{ missed: number; total: number }>>> {
  // Raw SQL bypasses column mapping, so the time goes in as ISO text cast
  // to timestamptz (the driver won't take a Date here).
  const now = sql`${input.now.toISOString()}::timestamptz`
  const localDay = sql<
    string | null
  >`to_char((coalesce(${tasks.dueAt}, ${tasks.startAt}) at time zone ${modernTimezone(input.timezone)})::date, 'YYYY-MM-DD')`
  const rows = await database
    .select({
      day: localDay,
      missed: sql<number>`count(*) filter (where ${tasks.status} = 'failed' or (${tasks.status} = 'open' and ${tasks.dueAt} < ${now}))::integer`,
      total: sql<number>`count(*)::integer`,
    })
    .from(tasks)
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.workspaceId, tasks.workspaceId),
        eq(workspaceMembers.userId, access.userId),
        isNull(workspaceMembers.deletedAt),
      ),
    )
    .where(
      and(
        eq(tasks.workspaceId, access.workspaceId),
        isNull(tasks.deletedAt),
        isNull(tasks.purgedAt),
        or(
          and(gte(tasks.dueAt, input.from), lt(tasks.dueAt, input.to)),
          and(
            isNull(tasks.dueAt),
            gte(tasks.startAt, input.from),
            lt(tasks.startAt, input.to),
          ),
          // No time at all: shown on today.
          and(
            eq(tasks.status, "open"),
            isNull(tasks.dueAt),
            isNull(tasks.startAt),
          ),
        ),
      ),
    )
    // By position: the day expression carries the time zone as a
    // parameter, and Postgres would not match a second copy of it.
    .groupBy(sql`1`)

  const summary = new Map<string, { missed: number; total: number }>()
  for (const row of rows) {
    // Untimed tasks group under a null day: they belong to today.
    const day = row.day ?? input.today
    const before = summary.get(day) ?? { missed: 0, total: 0 }
    summary.set(day, {
      missed: before.missed + Number(row.missed),
      total: before.total + Number(row.total),
    })
  }
  return summary
}
