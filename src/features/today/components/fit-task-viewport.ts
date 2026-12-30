// Attach to the portalled body when it mounts. Mobile browsers can pan
// the visible area as well as shorten it when the keyboard opens.
export function fitTaskViewport(body: HTMLDivElement | null) {
  const viewport = window.visualViewport
  const sheet = body?.parentElement
  const frame = sheet?.closest("#app-device-viewport")
  if (!body || !viewport || !sheet || !frame) return

  let pending = 0
  const update = () => {
    const bounds = frame.getBoundingClientRect()
    const bottom = viewport.offsetTop + viewport.height
    const covered = Math.max(0, bounds.bottom - bottom)
    const top = Math.max(0, viewport.offsetTop - bounds.top)
    sheet.style.setProperty("--sheet-covered", `${covered}px`)
    sheet.style.setProperty("--sheet-top", `${top}px`)
    sheet.toggleAttribute("data-compact", viewport.height < 360)

    // The pinned Create button can obscure a field even when the browser
    // considers it visible. Scroll only the form, leaving the page still.
    const field = document.activeElement
    if (!body.contains(field) || !field?.matches("input, textarea, select"))
      return
    const footer = body.querySelector(".quest-create-card__footer")
    const limit = (footer ?? body).getBoundingClientRect()
    const rect = field.getBoundingClientRect()
    const start = body.getBoundingClientRect().top + 4
    const end = (footer ? limit.top : limit.bottom) - 4
    if (rect.top < start) body.scrollTop += rect.top - start
    else if (rect.bottom > end)
      body.scrollTop += Math.min(rect.bottom - end, rect.top - start)
  }
  const schedule = () => {
    cancelAnimationFrame(pending)
    pending = requestAnimationFrame(update)
  }
  update()
  viewport.addEventListener("resize", schedule)
  viewport.addEventListener("scroll", schedule)
  body.addEventListener("focusin", schedule)
  return () => {
    cancelAnimationFrame(pending)
    viewport.removeEventListener("resize", schedule)
    viewport.removeEventListener("scroll", schedule)
    body.removeEventListener("focusin", schedule)
  }
}
