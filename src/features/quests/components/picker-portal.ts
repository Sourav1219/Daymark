export function pickerPortal(): HTMLElement | undefined {
  if (typeof document === "undefined") return undefined

  const activeDialog =
    document.activeElement instanceof Element
      ? document.activeElement.closest<HTMLElement>(
          '[data-slot="alert-dialog-content"]',
        )
      : null

  return (
    activeDialog ??
    document.querySelector<HTMLElement>(".restore-schedule-dialog") ??
    document.querySelector<HTMLElement>(".device-main-viewport") ??
    undefined
  )
}

// The trigger can sit outside the centred picker. Keep its scale origin on
// the nearest edge so the sheet stays inside the device frame.
export function openFromTrigger(
  panel: HTMLElement,
  trigger: HTMLElement | null,
) {
  if (
    !trigger ||
    !panel.animate ||
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
  )
    return
  const box = panel.getBoundingClientRect()
  const anchor = trigger.getBoundingClientRect()
  const x = Math.max(
    0,
    Math.min(box.width, anchor.left + anchor.width / 2 - box.left),
  )
  const y = Math.max(
    0,
    Math.min(box.height, anchor.top + anchor.height / 2 - box.top),
  )
  panel.style.transformOrigin = `${x}px ${y}px`
  panel.animate(
    [
      { opacity: 0, scale: "0.94" },
      { opacity: 1, scale: "1" },
    ],
    {
      duration: 210,
      easing: "cubic-bezier(.22,.8,.25,1)",
    },
  )
}
