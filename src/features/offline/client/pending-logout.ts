import { pendingLogoutCookie } from "@/features/authentication/config"

export const logoutEvent = "traketo:logout"
export function logoutPending() {
  return document.cookie.split("; ").includes(`${pendingLogoutCookie}=1`)
}

export function deferLogout() {
  document.cookie = `${pendingLogoutCookie}=1; Path=/; SameSite=Lax; Max-Age=604800${location.protocol === "https:" ? "; Secure" : ""}`
  window.dispatchEvent(new Event(logoutEvent))
}

export function notifyOtherTabs() {
  try {
    localStorage.setItem(logoutEvent, crypto.randomUUID())
  } catch {
    // The current tab can still sign out if browser storage is restricted.
  }
}
