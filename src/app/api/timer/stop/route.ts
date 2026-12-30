import { stopActiveTimer } from "@/features/timer/mutations/timer-mutation-service"
import { handleTimerRequest } from "../timer-request"

export const dynamic = "force-dynamic"

export async function POST(request: Request) {
  return handleTimerRequest(request, stopActiveTimer)
}
