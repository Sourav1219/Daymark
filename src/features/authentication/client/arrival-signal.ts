export type ArrivalKind = "signin" | "signup"

const key = "traketo:arrival"
const param = "traketoArrival"

// Only a successful redirect returns the same one-time ID to this tab.
// This is presentation state only, never a session or authorization token.
export function markArrival(kind: ArrivalKind, nextPath: string) {
  try {
    const id = crypto.getRandomValues(new Uint32Array(4)).join("-")
    const url = new URL(
      nextPath === "/app" ? "/today" : nextPath,
      window.location.origin,
    )
    url.searchParams.set(param, id)
    sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), kind, id }))
    return url.pathname + url.search + url.hash
  } catch {
    return nextPath
  }
}

export function markEmailArrival(form: HTMLFormElement, kind: ArrivalKind) {
  const next = form.elements.namedItem("next")
  if (next instanceof HTMLInputElement)
    next.value = markArrival(kind, next.value)
}

export function peekArrival(
  search: Pick<URLSearchParams, "get">,
): ArrivalKind | null {
  try {
    const id = search.get(param)
    if (!id) return null
    const raw = sessionStorage.getItem(key)
    if (!raw) return null
    const signal = JSON.parse(raw)
    const age = Date.now() - signal.at
    if (signal.id !== id || !(age >= 0 && age < 15 * 60_000)) return null
    return signal.kind === "signup" || signal.kind === "signin"
      ? signal.kind
      : null
  } catch {
    return null
  }
}

export function clearArrival() {
  const url = new URL(window.location.href)
  if (!url.searchParams.has(param)) return
  url.searchParams.delete(param)
  window.history.replaceState(null, "", url.pathname + url.search + url.hash)
  try {
    sessionStorage.removeItem(key)
  } catch {
    // Storage may be disabled.
  }
}
