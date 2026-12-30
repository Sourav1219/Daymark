import type { CSSProperties } from "react"

import { cn } from "@/lib/utils"

import styles from "./traketo-brand.module.css"

type BrandProps = Readonly<{ className?: string; size: number }>

function brandSizeStyle(size: number) {
  return { "--brand-icon-size": `${size}px` } as CSSProperties
}

export function BrandIcon({
  className,
  label,
  size,
}: BrandProps & Readonly<{ label: string }>) {
  return (
    <span
      aria-label={label}
      className={cn(styles.icon, className)}
      role="img"
      style={brandSizeStyle(size)}
    />
  )
}

export function BrandLockup({ className, size }: BrandProps) {
  return (
    <span className={cn(styles.lockup, className)} style={brandSizeStyle(size)}>
      <span aria-hidden="true" className={styles.icon} />
      <span>Traketo</span>
    </span>
  )
}
