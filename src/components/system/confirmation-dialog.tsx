"use client"

import type { ReactNode } from "react"
import { AlertDialog as AlertDialogPrimitive } from "radix-ui"
import { TriangleAlert, X } from "lucide-react"

import { Button } from "@/components/ui/button"
import styles from "./confirmation-dialog.module.css"

type ConfirmationDialogProps = Readonly<{
  cancelLabel?: string
  confirmLabel: string
  description: string
  onConfirm: () => void
  onOpenChange?: ((open: boolean) => void) | undefined
  open?: boolean | undefined
  title: string
  /** A custom trigger element (e.g. an icon button), `null` when controlled externally; else a Button. */
  trigger?: ReactNode | null
  triggerLabel: string
  variant?: "default" | "destructive"
}>

export function ConfirmationDialog({
  cancelLabel = "Cancel",
  confirmLabel,
  description,
  onConfirm,
  onOpenChange,
  open,
  title,
  trigger,
  triggerLabel,
  variant = "default",
}: ConfirmationDialogProps) {
  const portalContainer =
    typeof document !== "undefined"
      ? (document.getElementById("app-device-viewport") ?? undefined)
      : undefined

  return (
    <AlertDialogPrimitive.Root
      {...(open !== undefined ? { open } : {})}
      {...(onOpenChange ? { onOpenChange } : {})}
    >
      {trigger === null ? null : (
        <AlertDialogPrimitive.Trigger asChild>
          {trigger ?? (
            <Button
              variant={variant === "destructive" ? "destructive" : "outline"}
            >
              {triggerLabel}
            </Button>
          )}
        </AlertDialogPrimitive.Trigger>
      )}
      <AlertDialogPrimitive.Portal container={portalContainer}>
        <AlertDialogPrimitive.Overlay className={styles.overlay} />
        <AlertDialogPrimitive.Content
          className={styles.sheet}
          data-variant={variant}
        >
          <div aria-hidden="true" className={styles.grip} />
          <div className={styles.head}>
            <AlertDialogPrimitive.Title className={styles.title}>
              {title}
            </AlertDialogPrimitive.Title>
            <AlertDialogPrimitive.Cancel
              aria-label="Close"
              className={styles.close}
            >
              <X aria-hidden="true" />
            </AlertDialogPrimitive.Cancel>
          </div>
          <div className={styles.body}>
            <div className={styles.card}>
              <span aria-hidden="true" className={styles.icon}>
                <TriangleAlert />
              </span>
              <AlertDialogPrimitive.Description className={styles.description}>
                {description}
              </AlertDialogPrimitive.Description>
            </div>
            <div className={styles.actions}>
              <AlertDialogPrimitive.Cancel className={styles.cancel}>
                {cancelLabel}
              </AlertDialogPrimitive.Cancel>
              <AlertDialogPrimitive.Action
                className={styles.confirm}
                onClick={onConfirm}
              >
                {confirmLabel}
              </AlertDialogPrimitive.Action>
            </div>
          </div>
        </AlertDialogPrimitive.Content>
      </AlertDialogPrimitive.Portal>
    </AlertDialogPrimitive.Root>
  )
}
