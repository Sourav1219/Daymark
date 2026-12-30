import { suspendActiveTimer } from "@/features/timer/mutations/timer-mutation-service"
import { handleTimerRequest } from "../timer-request"

export const dynamic = "force-dynamic"

// Pause on page exit so resumeSuspendedTimerAction can resume on reload.
export async function POST(request: Request) {
  return handleTimerRequest(request, suspendActiveTimer)
}
