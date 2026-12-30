"use client"

import { useLogout } from "@/features/offline/components/offline-logout-button"

export function SwitchAccountButton() {
  const { logout, pending } = useLogout()

  return (
    <button
      className="session-expired__link"
      disabled={pending}
      onClick={logout}
      type="button"
    >
      {pending ? "Signing out…" : "Sign in with another account"}
    </button>
  )
}
