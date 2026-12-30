"use client"

import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react"
import Image from "next/image"
import { Download, Share, MonitorSmartphone } from "lucide-react"
import { getPlatform, isNativeApp } from "@/lib/platform/platform-bridge"
import "@/app/styles/install-sheet.css"

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>
}
const InstallContext = createContext<{
  prompt: InstallPromptEvent | null
  installed: boolean
  clear: () => void
}>({ prompt: null, installed: false, clear: () => {} })

// Browsers can offer installation before the user ever visits Profile.
export function InstallProvider({ children }: { children: ReactNode }) {
  const [prompt, setPrompt] = useState<InstallPromptEvent | null>(null)
  const [installed, setInstalled] = useState(false)
  useEffect(() => {
    function capture(event: Event) {
      if (isNativeApp()) return
      event.preventDefault()
      setInstalled(false)
      setPrompt(event as InstallPromptEvent)
    }
    function finish() {
      setPrompt(null)
      setInstalled(true)
    }
    window.addEventListener("beforeinstallprompt", capture)
    window.addEventListener("appinstalled", finish)
    return () => {
      window.removeEventListener("beforeinstallprompt", capture)
      window.removeEventListener("appinstalled", finish)
    }
  }, [])
  return (
    <InstallContext.Provider
      value={{ prompt, installed, clear: () => setPrompt(null) }}
    >
      {children}
    </InstallContext.Provider>
  )
}

function subscribe(callback: () => void) {
  const media = window.matchMedia?.("(display-mode: standalone)")
  media?.addEventListener("change", callback)
  return () => media?.removeEventListener("change", callback)
}
function serverSnapshot() {
  return true
}

export function useShowInstall() {
  const native = useSyncExternalStore(subscribe, isNativeApp, serverSnapshot)
  return !useContext(InstallContext).installed && !native
}

export function PwaInstallCard({ onClose }: { onClose: () => void }) {
  const { prompt, clear } = useContext(InstallContext)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)
  const ios =
    getPlatform() === "ios" ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  const android = getPlatform() === "android"
  const safari =
    /Safari/.test(navigator.userAgent) &&
    !/Chrome|Chromium|Edg/.test(navigator.userAgent)
  async function install() {
    if (!prompt || busy) return
    setBusy(true)
    try {
      await prompt.prompt()
      const choice = await prompt.userChoice
      if (choice.outcome === "accepted") onClose()
    } catch {
      setFailed(true)
    } finally {
      clear()
      setBusy(false)
    }
  }
  const steps = ios
    ? [
        "Open Traketo in Safari and tap Share.",
        "Choose Add to Home Screen, then tap Add.",
      ]
    : android
      ? [
          "Open the browser menu.",
          "Choose Install app or Add to Home screen, then confirm.",
        ]
      : safari
        ? [
            "Open the File menu in Safari.",
            "Choose Add to Dock, then click Add.",
          ]
        : [
            "Look for the install icon in the address bar or open the browser menu.",
            "Choose Install Traketo or Install app if available, then confirm.",
          ]
  return (
    <div className="install-panel">
      <div className="install-brand">
        <Image
          alt=""
          src="/icons/traketo-icon-192.png"
          width={54}
          height={54}
          unoptimized
        />
        <div>
          <strong>Traketo</strong>
          <p>
            {ios || android
              ? "Open your tasks from your home screen."
              : "Open Traketo in its own window."}
          </p>
        </div>
      </div>
      {prompt ? (
        <>
          <p className="install-info">
            <MonitorSmartphone size={18} />
            Use the same account and keep all your tasks.
          </p>
          <button
            className="install-action"
            disabled={busy}
            onClick={install}
            type="button"
          >
            <Download size={18} />
            {busy ? "Installing…" : "Install Traketo"}
          </button>
        </>
      ) : (
        <>
          {failed && (
            <p role="alert">Installation couldn’t start. Try these steps.</p>
          )}
          <h3>
            {ios
              ? "Add to Home Screen"
              : android
                ? "Install on Android"
                : safari
                  ? "Add to Dock"
                  : "Install from your browser"}
          </h3>
          <ol>
            {steps.map((step, i) => (
              <li key={step}>
                <span>{i + 1}</span>
                <div>
                  {step}
                  {ios && i === 0 && <Share aria-hidden size={16} />}
                </div>
              </li>
            ))}
          </ol>
        </>
      )}
    </div>
  )
}
