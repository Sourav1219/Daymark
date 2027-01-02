"use client"

import { useRef, useState } from "react"
import { ChevronDown, Clock3 } from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { openFromTrigger, pickerPortal } from "./picker-portal"
import { cn } from "@/lib/utils"

const timeOptions = Array.from({ length: 96 }, (_, index) => {
  const hours = Math.floor(index / 4)
  const minutes = (index % 4) * 15
  const value = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`
  const label = new Intl.DateTimeFormat("en", {
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(2000, 0, 1, hours, minutes))

  return { label, value }
})

const exactTimePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/u

function isIPhoneDevice(): boolean {
  if (typeof navigator === "undefined") return false

  if (/iPhone/iu.test(navigator.userAgent) || navigator.platform === "iPhone") {
    return true
  }

  // Safari can identify an iPhone requesting a desktop site as a Mac. The
  // touch and physical screen checks keep this fallback from matching Macs
  // and iPads while covering every current iPhone viewport and orientation.
  return Boolean(
    typeof window !== "undefined" &&
    navigator.platform === "MacIntel" &&
    navigator.maxTouchPoints > 1 &&
    Math.min(window.screen.width, window.screen.height) < 600,
  )
}

export function QuestTimePicker({
  ariaDescribedby,
  ariaInvalid,
  ariaLabel,
  compact = false,
  disabled,
  id,
  maxTime,
  minTime,
  minTimeMessage,
  onChange,
  portalContainer,
  showShortcuts = true,
  value,
}: Readonly<{
  ariaDescribedby?: string | undefined
  ariaInvalid?: boolean | undefined
  ariaLabel: string
  /** Clock-only trigger beside the shared schedule range inputs. */
  compact?: boolean
  disabled: boolean
  id: string
  /** Latest selectable time on the chosen local day. */
  maxTime?: string | undefined
  /** Earlier choices are visibly unavailable when the selected date is today. */
  minTime?: string | undefined
  /** Custom hint or validation text when earlier choices are unavailable. */
  minTimeMessage?: string | undefined
  onChange: (value: string) => void
  portalContainer?: HTMLElement | null | undefined
  showShortcuts?: boolean | undefined
  value: string
}>) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState(value)
  const [showIPhoneControl, setShowIPhoneControl] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)
  const exactInputRef = useRef<HTMLInputElement>(null)
  const draftIsComplete = exactTimePattern.test(draft)
  const draftIsElapsed = Boolean(draftIsComplete && minTime && draft < minTime)
  const draftIsTooLate = Boolean(draftIsComplete && maxTime && draft > maxTime)
  const draftIsUsable = draftIsComplete && !draftIsElapsed && !draftIsTooLate
  const visibleTimeOptions = timeOptions.filter(
    (option) =>
      (!minTime || option.value >= minTime) &&
      (!maxTime || option.value <= maxTime),
  )
  const [triggerPortal, setTriggerPortal] = useState<HTMLElement | null>(null)
  const portal = portalContainer ?? triggerPortal ?? pickerPortal()

  function updateExactTime(next: string) {
    // Native time inputs temporarily emit an empty value while a person edits
    // individual hour/minute segments. Keep that draft local so the parent
    // does not replace it with its 09:00/17:00 fallback mid-entry.
    setDraft(next)
    if (
      !compact &&
      exactTimePattern.test(next) &&
      (!minTime || next >= minTime) &&
      (!maxTime || next <= maxTime)
    ) {
      onChange(next)
    }
  }

  function acceptExactTime() {
    const next = exactInputRef.current?.value ?? draft
    if (
      !exactTimePattern.test(next) ||
      (minTime && next < minTime) ||
      (maxTime && next > maxTime)
    )
      return

    onChange(next)
    setOpen(false)
  }

  return (
    <Dialog
      onOpenChange={(nextOpen) => {
        if (nextOpen) {
          if (compact) {
            setTriggerPortal(
              trigger.current?.closest<HTMLElement>(
                '[data-slot="alert-dialog-content"]',
              ) ??
                trigger.current?.closest<HTMLElement>(".device-frame") ??
                null,
            )
          }
          const initialDraft =
            value && minTime && value < minTime
              ? minTime
              : value && maxTime && value > maxTime
                ? maxTime
                : value
          setDraft(initialDraft)
          setShowIPhoneControl(isIPhoneDevice())
        }
        setOpen(nextOpen)
      }}
      open={open}
    >
      <DialogTrigger asChild>
        <Button
          ref={trigger}
          aria-describedby={ariaDescribedby}
          aria-invalid={ariaInvalid}
          aria-label={ariaLabel}
          className={cn(
            compact ? "schedule-time-picker-button" : "quest-time-trigger",
            !compact && !value && "quest-time-trigger--empty",
          )}
          disabled={disabled}
          id={id}
          type="button"
          variant="outline"
        >
          <Clock3 aria-hidden="true" className="shrink-0" />
          {!compact && (
            <>
              <span>{value || "Set time"}</span>
              <ChevronDown
                aria-hidden="true"
                className="quest-time-trigger__chevron shrink-0"
              />
            </>
          )}
        </Button>
      </DialogTrigger>
      <DialogContent
        className="quest-time-popover quest-picker-dialog"
        onOpenAutoFocus={(event) => {
          if (dialogRef.current)
            openFromTrigger(dialogRef.current, trigger.current)
          if (!compact && !isIPhoneDevice()) return

          event.preventDefault()
          dialogRef.current?.focus({ preventScroll: true })
        }}
        overlayClassName="quest-picker-dialog__overlay"
        ref={dialogRef}
        {...(portal ? { portalContainer: portal } : {})}
      >
        <div className="quest-time-popover__header">
          <Clock3 aria-hidden="true" />
          <div>
            <DialogTitle>
              {compact ? ariaLabel : "Choose an exact time"}
            </DialogTitle>
            <DialogDescription>
              {showShortcuts
                ? "Enter any minute, or use a 15-minute shortcut."
                : "Enter the exact hour and minute."}
            </DialogDescription>
          </div>
        </div>

        <div className="quest-time-popover__exact">
          <label htmlFor={`${id}-exact`}>Exact time</label>
          <div
            className={cn(
              "quest-time-popover__input",
              showIPhoneControl && "quest-time-popover__input--iphone",
            )}
          >
            <Input
              aria-label={`${ariaLabel} exact value`}
              id={`${id}-exact`}
              max={maxTime}
              min={minTime}
              onChange={(event) => updateExactTime(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault()
                  acceptExactTime()
                }
              }}
              ref={exactInputRef}
              step={60}
              type="time"
              value={draft}
            />
            {showIPhoneControl ? (
              <ChevronDown
                aria-hidden="true"
                className="quest-time-popover__native-chevron"
              />
            ) : null}
          </div>
          <div className="quest-time-popover__exact-footer">
            <p aria-live="polite">
              {draftIsElapsed
                ? minTimeMessage
                  ? `Choose ${minTime} or later.`
                  : `Choose ${minTime} or later for today.`
                : draftIsTooLate
                  ? `Choose ${maxTime} or earlier for today.`
                  : !draftIsComplete && draft
                    ? "Enter a complete time."
                    : minTimeMessage
                      ? minTimeMessage
                      : minTime
                        ? maxTime
                          ? `Use a future time no later than ${maxTime}.`
                          : "Earlier times today are unavailable."
                        : "Use any hour and minute."}
            </p>
            <button
              disabled={!draftIsUsable}
              onClick={acceptExactTime}
              type="button"
            >
              Use time
            </button>
          </div>
        </div>

        {showShortcuts ? (
          <div aria-label="Time shortcuts" className="quest-time-popover__grid">
            {visibleTimeOptions.length > 0 ? (
              visibleTimeOptions.map((option) => (
                <button
                  aria-label={option.label}
                  aria-pressed={option.value === value}
                  key={option.value}
                  onClick={() => {
                    onChange(option.value)
                    setOpen(false)
                  }}
                  type="button"
                >
                  {option.label}
                </button>
              ))
            ) : (
              <p className="quest-time-popover__empty">
                No 15-minute shortcuts remain today. Enter an exact future time
                above.
              </p>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
