"use client"

import { type ReactElement, useEffect, useRef, useState } from "react"
import {
  Check,
  ChevronDown,
  Download,
  FileJson,
  FileText,
  LockKeyhole,
  PackageCheck,
  ShieldCheck,
  X,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import {
  exportAccountDataAction,
  type ExportDataState,
} from "@/features/authentication/application/account-security-actions"
import {
  accountExportIncludedSections,
  accountExportSecurityExclusions,
} from "@/features/authentication/export/account-export-manifest"

type ExportPhase = "confirm" | "exporting" | "ready" | "error"
type ExportResult = Extract<ExportDataState, { ok: true }>["data"]

function downloadBase64File(file: {
  base64: string
  filename: string
  mimeType: string
}) {
  const binary = atob(file.base64)
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mimeType }))
  const anchor = document.createElement("a")
  anchor.href = url
  anchor.download = file.filename
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 0)
}

function downloadJson(scope: string) {
  // Native downloads write to disk progressively, even on browsers without
  // the File System Access API. Completion belongs to the download manager.
  const form = document.createElement("form")
  form.method = "post"
  form.action = `/api/account/export?scope=${encodeURIComponent(scope)}`
  document.body.append(form)
  form.submit()
  form.remove()
}

export function AccountExportDialog({ trigger }: { trigger?: ReactElement }) {
  const [open, setOpen] = useState(false)
  const [phase, setPhase] = useState<ExportPhase>("confirm")
  const [includePdf, setIncludePdf] = useState(false)
  const [result, setResult] = useState<ExportResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [jsonRequested, setJsonRequested] = useState(false)
  const [jsonFlash, setJsonFlash] = useState(false)
  const [pdfFlash, setPdfFlash] = useState(false)
  const [isContentScrolling, setIsContentScrolling] = useState(false)
  const scrollHideTimer = useRef<number | null>(null)
  const jsonFlashTimer = useRef<number | null>(null)
  const pdfFlashTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (scrollHideTimer.current !== null) {
        window.clearTimeout(scrollHideTimer.current)
      }
      if (jsonFlashTimer.current !== null) {
        window.clearTimeout(jsonFlashTimer.current)
      }
      if (pdfFlashTimer.current !== null) {
        window.clearTimeout(pdfFlashTimer.current)
      }
    },
    [],
  )

  function clearFlashTimers() {
    if (jsonFlashTimer.current !== null) {
      window.clearTimeout(jsonFlashTimer.current)
      jsonFlashTimer.current = null
    }
    if (pdfFlashTimer.current !== null) {
      window.clearTimeout(pdfFlashTimer.current)
      pdfFlashTimer.current = null
    }
  }

  function reset() {
    clearFlashTimers()
    setPhase("confirm")
    setIncludePdf(false)
    setResult(null)
    setError(null)
    setJsonRequested(false)
    setJsonFlash(false)
    setPdfFlash(false)
    setIsContentScrolling(false)
  }

  function handleDownloadJson(scope: string) {
    downloadJson(scope)
    setJsonRequested(true)
    setJsonFlash(true)
    if (jsonFlashTimer.current !== null) {
      window.clearTimeout(jsonFlashTimer.current)
    }
    jsonFlashTimer.current = window.setTimeout(() => {
      setJsonFlash(false)
      jsonFlashTimer.current = null
    }, 2_600)
  }

  function handleDownloadPdf(file: NonNullable<ExportResult["pdf"]>) {
    downloadBase64File(file)
    setPdfFlash(true)
    if (pdfFlashTimer.current !== null) {
      window.clearTimeout(pdfFlashTimer.current)
    }
    pdfFlashTimer.current = window.setTimeout(() => {
      setPdfFlash(false)
      pdfFlashTimer.current = null
    }, 2_600)
  }

  function changeOpen(nextOpen: boolean) {
    if (!nextOpen && phase === "exporting") return
    setOpen(nextOpen)
    if (!nextOpen) reset()
  }

  async function startExport() {
    setError(null)
    setResult(null)
    setPhase("exporting")
    const response = await exportAccountDataAction({ includePdf }).catch(
      () => null,
    )

    if (!response?.ok) {
      setError(
        response && !response.ok
          ? response.error.message
          : "The archive could not be prepared. Please try again.",
      )
      setPhase("error")
      return
    }

    setResult(response.data)
    setPhase("ready")
  }

  const portalContainer =
    typeof document === "undefined"
      ? null
      : (document.getElementById("app-device-viewport") ?? document.body)

  return (
    <Dialog onOpenChange={changeOpen} open={open}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button
            className="security-action-card__button"
            type="button"
            variant="outline"
          >
            <Download aria-hidden="true" />
            Request export
          </Button>
        )}
      </DialogTrigger>

      <DialogContent
        aria-describedby="account-export-description"
        className={`account-export-dialog account-export-dialog--${phase}`}
        onEscapeKeyDown={(event) => {
          if (phase === "exporting") event.preventDefault()
        }}
        onPointerDownOutside={(event) => {
          if (phase === "exporting") event.preventDefault()
        }}
        overlayClassName="account-export-dialog__overlay"
        portalContainer={portalContainer}
      >
        {phase === "confirm" ? (
          <>
            <header className="account-export-dialog__header">
              <span
                aria-hidden="true"
                className="account-export-dialog__handle"
              />
              <DialogTitle>Export your data</DialogTitle>
              <DialogDescription id="account-export-description">
                Download a copy of your Traketo data.
              </DialogDescription>
              <button
                aria-label="Close export"
                className="account-export-dialog__close"
                onClick={() => changeOpen(false)}
                type="button"
              >
                <X aria-hidden="true" />
              </button>
            </header>
            <div
              className={`account-export-dialog__scroll-shell${
                isContentScrolling ? " is-scrolling" : ""
              }`}
            >
              <div
                className="account-export-dialog__scroll-content"
                onScroll={() => {
                  setIsContentScrolling(true)
                  if (scrollHideTimer.current !== null) {
                    window.clearTimeout(scrollHideTimer.current)
                  }
                  scrollHideTimer.current = window.setTimeout(
                    () => setIsContentScrolling(false),
                    500,
                  )
                }}
              >
                <fieldset className="account-export-dialog__formats">
                  <legend>Download format</legend>
                  <div className="account-export-dialog__format account-export-dialog__format--required">
                    <span>
                      <FileJson aria-hidden="true" />
                    </span>
                    <div>
                      <strong>JSON archive</strong>
                      <small>Complete account data</small>
                    </div>
                    <span className="account-export-dialog__included-label">
                      Included
                    </span>
                  </div>
                  <label className="account-export-dialog__format">
                    <input
                      checked={includePdf}
                      onChange={(event) => setIncludePdf(event.target.checked)}
                      type="checkbox"
                    />
                    <span>
                      <FileText aria-hidden="true" />
                    </span>
                    <div>
                      <strong>PDF summary</strong>
                      <small>Easy-to-read overview</small>
                    </div>
                    <i aria-hidden="true" />
                  </label>
                </fieldset>

                <details className="account-export-dialog__section">
                  <summary>
                    What’s included
                    <ChevronDown aria-hidden="true" />
                  </summary>
                  <ul className="account-export-dialog__included-list">
                    {accountExportIncludedSections.map((item) => (
                      <li key={item}>
                        <Check aria-hidden="true" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>
                </details>

                <details className="account-export-dialog__exclusions">
                  <summary>
                    <span>
                      <ShieldCheck aria-hidden="true" />
                    </span>
                    <div>
                      <strong>Sensitive security data is excluded</strong>
                      <small>See what is intentionally left out and why</small>
                    </div>
                  </summary>
                  <ul>
                    {accountExportSecurityExclusions.map((item) => (
                      <li key={item.category}>
                        <strong>{item.category}</strong>
                        <span>{item.details}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
              <span
                aria-hidden="true"
                className="account-export-dialog__scroll-indicator"
              />
            </div>

            <div className="account-export-dialog__actions">
              <Button onClick={startExport} type="button">
                <LockKeyhole aria-hidden="true" />
                Prepare export
              </Button>
            </div>
          </>
        ) : null}

        {phase === "exporting" ? (
          <div className="account-export-dialog__status">
            <span className="account-export-dialog__spinner" aria-hidden="true">
              <PackageCheck />
            </span>
            <span className="account-export-dialog__eyebrow">
              Building archive
            </span>
            <DialogTitle>Your export is being prepared</DialogTitle>
            <DialogDescription id="account-export-description">
              Keep this window open. Your files stay private and will be ready
              to download here.
            </DialogDescription>
            <div
              aria-label="Export progress"
              className="account-export-dialog__progress"
              role="progressbar"
            >
              <span />
            </div>
          </div>
        ) : null}

        {phase === "ready" && result ? (
          <>
            <div className="account-export-dialog__status account-export-dialog__status--ready">
              <div className="account-export-dialog__ready-hero">
                <span
                  className="account-export-dialog__ready-icon"
                  aria-hidden="true"
                >
                  <Check />
                </span>
                <span className="account-export-dialog__eyebrow">
                  Export ready
                </span>
                <DialogTitle>Your private archive is ready</DialogTitle>
                <DialogDescription id="account-export-description">
                  {result.summary.partial
                    ? "The PDF summarizes part of your data. Download JSON for all records."
                    : "Your JSON archive will be generated when you download it."}
                </DialogDescription>
              </div>

              <section
                aria-label="Export summary"
                className="account-export-dialog__summary"
              >
                <div className="account-export-dialog__summary-heading">
                  <span>Archive overview</span>
                  <small>Account-wide export</small>
                </div>
                <div className="account-export-dialog__summary-grid">
                  <span>
                    <strong>{result.summary.tasks}</strong>
                    <small>Tasks</small>
                  </span>
                  <span>
                    <strong>{result.summary.sessions}</strong>
                    <small>Sessions</small>
                  </span>
                  <span>
                    <strong>{result.summary.workspaces}</strong>
                    <small>Workspaces</small>
                  </span>
                  <span>
                    <strong>{result.summary.sharedGroups}</strong>
                    <small>Shared groups</small>
                  </span>
                  <span>
                    <strong>{result.summary.consentRecords}</strong>
                    <small>Consent records</small>
                  </span>
                </div>
              </section>

              <div
                aria-label="Files ready to download"
                className="account-export-dialog__ready-files"
              >
                <div className="account-export-dialog__ready-file">
                  <span aria-hidden="true">
                    <FileJson />
                  </span>
                  <div>
                    <strong>JSON archive</strong>
                    <small>Complete structured account data</small>
                  </div>
                  <em data-status={jsonRequested ? "started" : "ready"}>
                    {jsonRequested ? "Started" : "Ready"}
                  </em>
                </div>
                {result.pdf ? (
                  <div className="account-export-dialog__ready-file">
                    <span aria-hidden="true">
                      <FileText />
                    </span>
                    <div>
                      <strong>PDF summary</strong>
                      <small>Readable companion document</small>
                    </div>
                    <button
                      data-status={pdfFlash ? "started" : "idle"}
                      onClick={() => handleDownloadPdf(result.pdf!)}
                      type="button"
                    >
                      {pdfFlash ? "Started" : "Download PDF"}
                    </button>
                  </div>
                ) : null}
              </div>

              <p aria-live="polite" className="sr-only" role="status">
                {jsonFlash
                  ? "JSON archive download started."
                  : pdfFlash
                    ? "PDF summary download started."
                    : ""}
              </p>

              <p className="account-export-dialog__privacy-note">
                <LockKeyhole aria-hidden="true" />
                Store this archive somewhere only you can access.
              </p>
            </div>

            <div className="account-export-dialog__actions account-export-dialog__ready-actions">
              <Button
                onClick={() => changeOpen(false)}
                type="button"
                variant="outline"
              >
                Done
              </Button>
              <Button
                data-status={jsonFlash ? "started" : "idle"}
                onClick={() => handleDownloadJson(result.json.scope)}
                type="button"
              >
                {jsonFlash ? (
                  <Check aria-hidden="true" />
                ) : (
                  <Download aria-hidden="true" />
                )}
                {jsonFlash ? "Download started" : "Download JSON"}
              </Button>
            </div>
          </>
        ) : null}

        {phase === "error" ? (
          <div className="account-export-dialog__status account-export-dialog__status--error">
            <span className="account-export-dialog__hero-icon">
              <LockKeyhole aria-hidden="true" />
            </span>
            <span className="account-export-dialog__eyebrow">
              Export interrupted
            </span>
            <DialogTitle>We couldn’t prepare the archive</DialogTitle>
            <DialogDescription id="account-export-description">
              {error}
            </DialogDescription>
            <div className="account-export-dialog__actions">
              <Button
                onClick={() => changeOpen(false)}
                type="button"
                variant="outline"
              >
                Close
              </Button>
              <Button onClick={startExport} type="button">
                Try again
              </Button>
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
