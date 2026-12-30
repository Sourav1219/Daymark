"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect } from "react"

export function TimezoneLink() {
  const router = useRouter()
  useEffect(() => {
    function followOldLink() {
      if (window.location.hash === "#settings-timezone")
        router.replace("/profile/timezone")
      if (window.location.hash === "#push-notifications-heading")
        router.replace("/profile/notifications")
    }
    followOldLink()
    window.addEventListener("hashchange", followOldLink)
    return () => window.removeEventListener("hashchange", followOldLink)
  }, [router])
  return (
    <Link
      id="settings-timezone"
      className="font-bold text-system-blue"
      href="/profile/timezone"
    >
      Change time zone
    </Link>
  )
}
