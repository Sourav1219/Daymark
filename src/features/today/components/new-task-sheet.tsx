"use client"

import { useEffect, useRef } from "react"
import { prefersReducedMotion, useTaskSheetSteps } from "./use-task-sheet-steps"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import { QuestCreateForm } from "@/features/quests/components/quest-create-form"
import type { QuestGateOption } from "@/features/quests/components/quest-form-fields"
import { fitTaskViewport } from "./fit-task-viewport"
import type { SavedTask } from "./task-added-notice"
import { useSheetDismiss } from "@/features/quests/components/use-sheet-dismiss"

import "@/app/styles/quest-studio.css"
import "@/app/styles/new-task-sheet.css"

/**
 * Task creation from any page (the bottom bar's +), one step at a time: the sheet opens
 * small with just the title; When slides in once there is one; choosing
 * When brings Priority, Type, Notes and More options, and the sheet rises
 * to the full screen. Create stays pinned at the bottom throughout, ready
 * as soon as there is a title. The host confirms successful saves.
 */
export function NewTaskSheet({
  customTypes,
  gates,
  initialDate,
  onCreated,
  onOpenChange,
  open,
  timezone,
}: Readonly<{
  /** Custom type names already in use, offered when Custom is picked. */
  customTypes?: readonly string[] | undefined
  gates?: readonly QuestGateOption[] | undefined
  initialDate?: string | undefined
  onCreated?: ((task: SavedTask) => void) | undefined
  onOpenChange: (open: boolean) => void
  open: boolean
  timezone: string
}>) {
  return (
    <Dialog onOpenChange={onOpenChange} open={open}>
      {open ? (
        <NewTaskSheetContent
          customTypes={customTypes}
          gates={gates}
          initialDate={initialDate}
          onCreated={onCreated}
          onClose={() => onOpenChange(false)}
          timezone={timezone}
        />
      ) : null}
    </Dialog>
  )
}

/**
 * The open sheet. Mounted fresh each time it opens, so it always starts at
 * the first step and its history entry (back closes it) lives as long.
 */
function NewTaskSheetContent({
  customTypes,
  gates,
  initialDate,
  onCreated,
  onClose,
  timezone,
}: Readonly<{
  customTypes?: readonly string[] | undefined
  gates?: readonly QuestGateOption[] | undefined
  initialDate?: string | undefined
  onCreated?: ((task: SavedTask) => void) | undefined
  onClose: () => void
  timezone: string
}>) {
  const {
    cancelAdvance,
    step,
    hasTitle,
    sheetRef,
    advance,
    onClick,
    onInput,
    onScroll,
  } = useTaskSheetSteps(1, false)
  const exitTimer = useRef(0)
  useEffect(() => () => window.clearTimeout(exitTimer.current), [])

  // The form scrolls once grown, so a pull starts only from the top strip:
  // down closes, up shows every step at once.
  const { leaveThen, sheetProps } = useSheetDismiss({
    disabled: false,
    dragFrom: ".today-sheet__grip, .today-sheet__head",
    onClose,
    onPullUp: step < 3 ? () => advance(3) : undefined,
    open: true,
  })

  return (
    <DialogContent
      className="today-sheet"
      data-step={step}
      onOpenAutoFocus={(event) => {
        // Straight to the title, the first step.
        event.preventDefault()
        sheetRef.current
          ?.querySelector<HTMLInputElement>('input[name="title"]')
          ?.focus({ preventScroll: true })
      }}
      onPointerDownOutside={(event) => {
        // The bar's × closes the sheet itself; a press on it is not an
        // outside tap that should close (and then reopen) the sheet.
        const target = event.target as Element | null
        if (target?.closest?.(".tab-new")) event.preventDefault()
      }}
      overlayClassName="today-sheet__overlay"
      portalContainer={document.getElementById("app-device-viewport")}
      ref={sheetRef}
      {...sheetProps}
    >
      <div className="today-sheet__grip" aria-hidden="true" />
      <div className="today-sheet__head">
        <div>
          <DialogTitle className="today-sheet__title">New task</DialogTitle>
          <DialogDescription className="today-sheet__description">
            {step === 1
              ? "Start with a title. You can set a time next."
              : "Choose a day or keep it flexible."}
          </DialogDescription>
        </div>
        {/* The bar's × closes the sheet on screen, as do a swipe down and
        Esc; this one stays for screen readers and keyboards, which the
        open sheet keeps inside it. */}
        <button className="sr-only" onClick={onClose} type="button">
          Close
        </button>
      </div>
      <div
        className="today-sheet__body"
        ref={fitTaskViewport}
        onClick={onClick}
        onInput={onInput}
        onScroll={onScroll}
      >
        <QuestCreateForm
          customTypes={customTypes}
          gates={gates}
          initialDate={initialDate}
          onCreated={(task) => {
            leaveThen(() => {
              const sheet = sheetRef.current
              const button = sheet?.querySelector<HTMLButtonElement>(
                ".quest-composer__submit",
              )
              if (!sheet || !button || !onCreated) {
                onClose()
                return
              }
              cancelAdvance()
              onCreated({
                ...task,
                origin: button.getBoundingClientRect(),
              })
              if (prefersReducedMotion()) {
                onClose()
                return
              }
              sheet.inert = true
              sheet.dataset.delivering = ""
              exitTimer.current = window.setTimeout(onClose, 340)
            })
          }}
          onOfflineQueued={onClose}
          step={step}
          submitDisabled={!hasTitle}
          timezone={timezone}
        />
      </div>
    </DialogContent>
  )
}
