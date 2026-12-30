"use client"

import type { StreakDetails } from "@/features/progression/queries/progression-query-service"
import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react"
import { useRouter } from "next/navigation"

import {
  TaskCompletedPopup,
  type CompletedTaskNotice,
} from "@/features/quests/components/task-completed-popup"
import {
  StreakCelebrationPopup,
  type StreakCelebrationNotice,
} from "@/features/progression/components/streak-celebration-popup"

import {
  nextCompletionReaction,
  type CompletionReaction,
} from "./completion-reaction"

type ShowTaskCompletion = (task: CompletedTaskNotice) => void
type ShowStreakCelebration = (count: number, details?: StreakDetails) => void

const TaskCompletionCelebrationContext = createContext<ShowTaskCompletion>(
  () => undefined,
)
const StreakCelebrationContext = createContext<ShowStreakCelebration>(
  () => undefined,
)

export function TaskCompletionCelebrationProvider({
  children,
}: Readonly<{ children: ReactNode }>) {
  const router = useRouter()
  const lastReaction = useRef<CompletionReaction | null>(null)
  const [completedTask, setCompletedTask] = useState<{
    task: CompletedTaskNotice
    reaction: CompletionReaction | null
  } | null>(null)
  const [streakNotice, setStreakNotice] =
    useState<StreakCelebrationNotice | null>(null)
  const showCompletion = useCallback<ShowTaskCompletion>((task) => {
    if (task.streakIncreased && task.currentStreak !== undefined) {
      setCompletedTask(null)
      setStreakNotice({ count: task.currentStreak, task })
      return
    }

    setStreakNotice(null)
    const reaction = task.caughtUpCount
      ? null
      : nextCompletionReaction(lastReaction.current)
    if (reaction) lastReaction.current = reaction
    setCompletedTask({ task, reaction })
  }, [])
  const showStreak = useCallback<ShowStreakCelebration>((count, details) => {
    setCompletedTask(null)
    setStreakNotice({ count, details })
  }, [])
  const dismissCompletion = useCallback(() => {
    setCompletedTask(null)
    setStreakNotice(null)
    router.refresh()
  }, [router])

  return (
    <TaskCompletionCelebrationContext.Provider value={showCompletion}>
      <StreakCelebrationContext.Provider value={showStreak}>
        {children}
        {streakNotice ? (
          <StreakCelebrationPopup
            key={`${streakNotice.count}:${streakNotice.task?.id ?? "manual"}`}
            notice={streakNotice}
            onDismiss={dismissCompletion}
          />
        ) : completedTask ? (
          <TaskCompletedPopup
            key={`${completedTask.task.id}:${completedTask.task.version}`}
            onDismiss={dismissCompletion}
            task={completedTask.task}
            reaction={completedTask.reaction}
          />
        ) : null}
      </StreakCelebrationContext.Provider>
    </TaskCompletionCelebrationContext.Provider>
  )
}

export function useTaskCompletionCelebration() {
  return useContext(TaskCompletionCelebrationContext)
}

export function useStreakCelebration() {
  return useContext(StreakCelebrationContext)
}
