"use client"

import { SignOutScreen } from "./sign-out-screen"

type SignOutPageClientProps = Readonly<{
  nextPath: string
  reason?: string | null
}>

export function SignOutPageClient({
  nextPath,
  reason,
}: SignOutPageClientProps) {
  return <SignOutScreen nextPath={nextPath} reason={reason} />
}
