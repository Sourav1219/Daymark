"use client"

import { useFormStatus } from "react-dom"

import { Button } from "@/components/ui/button"

export function MutationSubmitButton({
  className,
  disabled = false,
  idleLabel,
  pendingLabel,
}: Readonly<{
  className?: string | undefined
  disabled?: boolean | undefined
  idleLabel: string
  pendingLabel: string
}>) {
  const { pending } = useFormStatus()

  return (
    <Button
      aria-busy={pending}
      data-pending-action={pending || undefined}
      className={className}
      disabled={disabled || pending}
      type="submit"
    >
      {pending ? pendingLabel : idleLabel}
    </Button>
  )
}
