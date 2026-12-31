import type { ReactNode } from "react"

import { cn } from "@/lib/utils"

type PageHeadingProps = Readonly<{
  actions?: ReactNode
  as?: "h1" | "h2"
  className?: string
  description?: string
  eyebrow: string
  title: string
}>

export function PageHeading({
  actions,
  as: Component = "h1",
  className,
  description,
  eyebrow,
  title,
}: PageHeadingProps) {
  return (
    <header
      className={cn(
        "management-heading enter-up flex flex-col gap-2",
        className,
      )}
    >
      {eyebrow !== title && (
        <span className="management-heading__section">{eyebrow}</span>
      )}

      <div className="flex items-start justify-between gap-3">
        <Component className="management-heading__title">{title}</Component>
        {actions ? <div className="shrink-0 pt-1">{actions}</div> : null}
      </div>

      {description ? (
        <p className="management-heading__description">{description}</p>
      ) : null}
    </header>
  )
}
