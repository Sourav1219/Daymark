import type { Route } from "next"
import Link from "next/link"
import {
  ArrowRight,
  Check,
  Clock3,
  LockKeyhole,
  UserRoundMinus,
} from "lucide-react"
import { BrandLockup } from "@/components/brand/traketo-brand"
import styles from "./sign-out.module.css"

function signOutMessage(reason?: string | null) {
  switch (reason) {
    case "offline":
      return {
        icon: LockKeyhole,
        heading: "Signed out on this device",
        description:
          "Traketo will finish signing you out when it reconnects. Sign back in and unlock offline data to sync any saved changes.",
      }
    case "deleted":
      return {
        icon: UserRoundMinus,
        heading: "Account deleted",
        description:
          "Your account and workspace have been permanently deleted. This can’t be undone.",
      }
    case "remote":
    case "revoked":
      return {
        icon: LockKeyhole,
        heading: "This device is signed out",
        description:
          "You were signed out from another session. Sign in again to continue on this device.",
      }
    case "expired":
      return {
        icon: Clock3,
        heading: "Your session expired",
        description: "Sign in again to pick up where you left off.",
      }
    default:
      return {
        icon: LockKeyhole,
        heading: "You’re signed out",
        description:
          "Your tasks, streaks and progress will be here when you return.",
      }
  }
}

type Props = Readonly<{
  nextPath?: string
  reason?: string | null | undefined
  loading?: boolean
}>

export function SignOutScreen({
  nextPath = "/today",
  reason,
  loading = false,
}: Props) {
  const { icon: Icon, heading, description } = signOutMessage(reason)
  const deleted = reason === "deleted"
  const loginHref =
    `/sign-in?mode=login&next=${encodeURIComponent(nextPath)}` as Route
  return (
    <main className={styles.stage} id="main-content" aria-busy={loading}>
      <section
        className={styles.screen}
        aria-labelledby={loading ? undefined : "sign-out-title"}
        data-loading={loading}
      >
        {loading && (
          <span className="sr-only" role="status">
            Loading account status
          </span>
        )}
        <Link className={styles.brand} href="/sign-in" title="Traketo Home">
          <BrandLockup size={28} />
        </Link>
        <div className={styles.content} inert={loading}>
          <div className={styles.art} aria-hidden="true">
            <div className={styles.tile}>
              <Icon
                size={38}
                strokeWidth={2.1}
                fill="currentColor"
                fillOpacity={0.1}
              />
              {Icon === LockKeyhole && (
                <span>
                  <Check size={16} strokeWidth={3} />
                </span>
              )}
            </div>
          </div>
          <h1 id="sign-out-title">{heading}</h1>
          <p>{description}</p>
        </div>
        <div className={styles.actions} inert={loading}>
          <Link
            className={styles.primary}
            id="session-reauth-btn"
            href={deleted ? "/sign-up" : loginHref}
          >
            {deleted ? "Create a new account" : "Sign in again"}
            <ArrowRight size={19} aria-hidden="true" />
          </Link>
          <Link
            className={styles.secondary}
            href={deleted ? "/sign-in" : loginHref}
          >
            {deleted ? "Sign in with a different account" : "Switch account"}
          </Link>
        </div>
      </section>
    </main>
  )
}
