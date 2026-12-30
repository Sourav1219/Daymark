import type { Metadata } from "next"
import { notFound } from "next/navigation"
import type { ReactNode } from "react"

export const metadata: Metadata = {
  robots: { follow: false, index: false },
  title: "Design lab",
}

/**
 * Design previews used while exploring new screens. They exist only in
 * development: a production build answers every /design route with 404.
 */
export default function DesignLayout({ children }: { children: ReactNode }) {
  if (process.env.NODE_ENV === "production") notFound()
  return children
}
