import "@/app/styles/today-page.css"
import "@/app/styles/home-classification.css"
import "@/app/styles/notifications.css"
import "@/app/styles/today-redesign.css"

import type { AccessContext } from "@/features/authentication/authorization/access-context"
import { getLabelList } from "@/features/labels/queries/label-query-service"
import { localDateForInstant } from "@/features/progression/domain/progression"
import { getStreakDetails } from "@/features/progression/queries/progression-query-service"
import { resolveTodayDate } from "@/features/quests/domain/today-window"
import { getTasksDeletedToday } from "@/features/quests/queries/quest-query-service"
import type { QuestListFilters } from "@/features/quests/domain/types"
import { getReminderInbox } from "@/features/reminders/queries/reminder-query-service"
import { getDailyStudyHistory } from "@/features/timer/queries/timer-query-service"
import { TodayDays } from "@/features/today/components/today-days"
import { requireUser } from "@/features/authentication/server/authorization"
import { getHomePages, getWeekMarks } from "@/features/today/queries/home-query"
import { getAuthorizedWorkspaceSummary } from "@/features/workspaces/application/get-workspace-summary"

type TodayViewProps = Readonly<{
  access: AccessContext
  filters: QuestListFilters
  focusedQuestId?: string | undefined
  requestedDate?: string | undefined
}>

export async function TodayView({
  access,
  filters,
  focusedQuestId,
  requestedDate,
}: TodayViewProps) {
  const now = new Date()
  const [workspace, user] = await Promise.all([
    getAuthorizedWorkspaceSummary(access),
    requireUser(),
  ])
  if (!workspace) throw new Error("Workspace access is unavailable.")
  const timezone = workspace.timezone
  const todayDate = localDateForInstant(now, timezone)
  const selectedDate = resolveTodayDate(requestedDate, todayDate, timezone)
  const homeFilters = {
    taskType: "any",
    customType: null,
    priority: "any",
    labelId: filters.labelId,
  } as const
  const [
    streak,
    { pages, facets },
    labels,
    inbox,
    history,
    weekMarks,
    deleted,
  ] = await Promise.all([
    getStreakDetails(access, { now, timezone }),
    getHomePages(
      access,
      selectedDate,
      timezone,
      homeFilters,
      now,
      focusedQuestId,
    ),
    getLabelList(access),
    getReminderInbox(access, { now }),
    getDailyStudyHistory(access, timezone, undefined, selectedDate),
    getWeekMarks(access, selectedDate, timezone, now),
    // Only a nicety: Home loads without it if it fails.
    getTasksDeletedToday(access, now, timezone).catch(() => 0),
  ])

  return (
    <div className="today-page">
      <TodayDays
        activeLabelId={filters.labelId}
        facets={facets}
        focusedQuestId={focusedQuestId}
        history={history}
        inbox={inbox}
        initialPages={pages}
        labels={labels}
        referenceNow={now.toISOString()}
        selectedDate={selectedDate}
        streak={streak.current}
        streakDetails={streak}
        timezone={timezone}
        todayDate={todayDate}
        userName={user.name}
        weekMarks={weekMarks}
        deletedToday={deleted}
      />
    </div>
  )
}
