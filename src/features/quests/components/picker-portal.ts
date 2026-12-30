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
