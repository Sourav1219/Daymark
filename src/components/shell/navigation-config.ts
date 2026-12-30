import type { Route } from "next"
import { House, Timer, Trophy, UserRound, type LucideIcon } from "lucide-react"

export type ShellNavigationItem = Readonly<{
  href: Route
  icon: LucideIcon
  label: string
}>

/**
 * Primary destinations surfaced in the native bottom tab bar, two each side
 * of the raised + (New task). Adding a task happens there, so the Tasks
 * page is not a tab; its Trash opens from Profile.
 */
export const primaryNavigationItems: readonly ShellNavigationItem[] = [
  { href: "/today", icon: House, label: "Home" },
  { href: "/timer" as Route, icon: Timer, label: "Timer" },
  { href: "/progress", icon: Trophy, label: "Progress" },
  { href: "/profile" as Route, icon: UserRound, label: "Profile" },
]
