"use client"

import { useAppearance } from "@/components/system/appearance-provider"

export function ProfileHeading({ loading = false }: { loading?: boolean }) {
  const { dark, toggle } = useAppearance()
  const label = dark ? "Switch to light theme" : "Switch to dark theme"

  return (
    <header className="pf-head">
      <div>
        <h1 className="pf-title">Profile</h1>
        <p>Your account and preferences</p>
      </div>
      <button
        type="button"
        className="pf-theme"
        aria-label={label}
        title={label}
        disabled={loading}
        onClick={(event) => toggle(event.currentTarget)}
      >
        <span aria-hidden="true" />
      </button>
    </header>
  )
}
