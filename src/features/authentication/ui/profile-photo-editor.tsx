"use client"

import Image from "next/image"
import { useCallback, useEffect, useRef, useState, useTransition } from "react"
import { createPortal } from "react-dom"
import {
  Camera,
  Check,
  FlipHorizontal2,
  ImagePlus,
  LoaderCircle,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
  ZoomIn,
} from "lucide-react"

import { Button } from "@/components/ui/button"
import {
  deleteProfilePhotoAction,
  updateProfilePhotoAction,
} from "@/features/authentication/application/profile-photo-actions"
import {
  allowedProfilePhotoSourceTypes,
  maximumProfilePhotoBytes,
  maximumProfilePhotoSourceBytes,
  maximumProfilePhotoSourcePixels,
  profilePhotoDimension,
} from "@/features/authentication/profile-photo/constants"

type ImageMetrics = Readonly<{ height: number; width: number }>
type Offset = Readonly<{ x: number; y: number }>
type PhotoFeedback = "removed" | "updated" | "updating" | null

const initialOffset: Offset = { x: 0, y: 0 }
const maximumZoom = 3
const minimumSourceSide = 128
const previewSize = 38

function rotatedDimensions(metrics: ImageMetrics, rotation: number) {
  return Math.abs(rotation % 180) === 90
    ? { height: metrics.width, width: metrics.height }
    : metrics
}

function clampZoom(value: number) {
  return Math.max(1, Math.min(maximumZoom, value))
}

function clampOffset(
  offset: Offset,
  metrics: ImageMetrics,
  rotation: number,
  viewport: number,
  zoom: number,
): Offset {
  const oriented = rotatedDimensions(metrics, rotation)
  const baseScale = Math.max(
    viewport / oriented.width,
    viewport / oriented.height,
  )
  const maxX = Math.max(0, (oriented.width * baseScale * zoom - viewport) / 2)
  const maxY = Math.max(0, (oriented.height * baseScale * zoom - viewport) / 2)
  return {
    x: Math.max(-maxX, Math.min(maxX, offset.x)),
    y: Math.max(-maxY, Math.min(maxY, offset.y)),
  }
}

function pointerDistance(
  a: Readonly<{ x: number; y: number }>,
  b: Readonly<{ x: number; y: number }>,
) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}

function canvasBlob(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, "image/webp", quality))
}

async function makeCroppedPhoto(
  image: HTMLImageElement,
  metrics: ImageMetrics,
  offset: Offset,
  rotation: number,
  flipped: boolean,
  viewport: number,
  zoom: number,
) {
  const normalizedRotation = ((rotation % 360) + 360) % 360
  const oriented = rotatedDimensions(metrics, normalizedRotation)
  const rotated = document.createElement("canvas")
  rotated.width = oriented.width
  rotated.height = oriented.height
  const rotatedContext = rotated.getContext("2d")
  if (!rotatedContext) throw new Error("Image editing is unavailable.")

  // Match preview transform order: scaleX(flipped) * rotate(theta).
  rotatedContext.translate(oriented.width / 2, oriented.height / 2)
  if (flipped) rotatedContext.scale(-1, 1)
  rotatedContext.rotate((normalizedRotation * Math.PI) / 180)
  rotatedContext.drawImage(
    image,
    -metrics.width / 2,
    -metrics.height / 2,
    metrics.width,
    metrics.height,
  )

  const displayScale =
    Math.max(viewport / oriented.width, viewport / oriented.height) * zoom
  const sourceSize = viewport / displayScale
  const sourceX = (oriented.width - sourceSize) / 2 - offset.x / displayScale
  const sourceY = (oriented.height - sourceSize) / 2 - offset.y / displayScale

  const output = document.createElement("canvas")
  output.width = profilePhotoDimension
  output.height = profilePhotoDimension
  const outputContext = output.getContext("2d")
  if (!outputContext) throw new Error("Image editing is unavailable.")
  outputContext.imageSmoothingEnabled = true
  outputContext.imageSmoothingQuality = "high"
  outputContext.drawImage(
    rotated,
    sourceX,
    sourceY,
    sourceSize,
    sourceSize,
    0,
    0,
    profilePhotoDimension,
    profilePhotoDimension,
  )

  for (const quality of [0.9, 0.82, 0.74, 0.66]) {
    const blob = await canvasBlob(output, quality)
    if (blob && blob.size <= maximumProfilePhotoBytes) return blob
  }
  throw new Error("This photo could not be compressed below 400 KiB.")
}

export function ProfilePhotoEditor({
  currentPhotoUrl,
  name,
  onUpdated,
}: Readonly<{
  currentPhotoUrl: string | null
  name: string
  onUpdated: (photoUrl: string | null) => void
}>) {
  const [open, setOpen] = useState(false)
  const [sourceUrl, setSourceUrl] = useState<string | null>(null)
  const [metrics, setMetrics] = useState<ImageMetrics | null>(null)
  const [offset, setOffset] = useState<Offset>(initialOffset)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0)
  const [flipped, setFlipped] = useState(false)
  const [viewport, setViewport] = useState(256)
  const [dragging, setDragging] = useState(false)
  const [dropActive, setDropActive] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<PhotoFeedback>(null)
  const [pending, startTransition] = useTransition()
  const inputRef = useRef<HTMLInputElement>(null)
  const cropRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const objectUrlRef = useRef<string | null>(null)
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const pointersRef = useRef(new Map<number, { x: number; y: number }>())
  const pinchStartRef = useRef<Readonly<{
    distance: number
    zoom: number
  }> | null>(null)
  const dragRef = useRef<Readonly<{
    offset: Offset
    pointerId: number
    x: number
    y: number
  }> | null>(null)

  const releaseSource = useCallback(() => {
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    objectUrlRef.current = null
    setSourceUrl(null)
    setMetrics(null)
    setFlipped(false)
    setRotation(0)
    setZoom(1)
    setOffset(initialOffset)
  }, [])

  const showFeedback = useCallback((next: Exclude<PhotoFeedback, null>) => {
    setFeedback(next)
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current)
    if (next !== "updating") {
      feedbackTimerRef.current = setTimeout(() => setFeedback(null), 3_000)
    }
  }, [])

  const close = useCallback(() => {
    if (pending) return
    releaseSource()
    setError(null)
    setDragging(false)
    setDropActive(false)
    pointersRef.current.clear()
    pinchStartRef.current = null
    dragRef.current = null
    setOpen(false)
  }, [pending, releaseSource])

  useEffect(
    () => () => {
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current)
    },
    [],
  )

  useEffect(() => {
    if (!open) return
    const crop = cropRef.current
    if (!crop) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.width > 0) {
        setViewport(entry.contentRect.width)
      }
    })
    observer.observe(crop)
    return () => observer.disconnect()
  }, [open, sourceUrl])

  useEffect(() => {
    if (!open) return
    const appViewport = document.getElementById("app-device-viewport")
    appViewport?.classList.add("has-modal-open")
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close()
    }
    document.addEventListener("keydown", onKeyDown)
    return () => {
      appViewport?.classList.remove("has-modal-open")
      document.removeEventListener("keydown", onKeyDown)
    }
  }, [close, open])

  const chooseFile = useCallback(
    (file: File | undefined) => {
      if (!file) return
      setError(null)
      setDropActive(false)
      if (
        !allowedProfilePhotoSourceTypes.includes(
          file.type as (typeof allowedProfilePhotoSourceTypes)[number],
        )
      ) {
        setError("Choose a JPEG, PNG, or WebP image.")
        return
      }
      if (file.size > maximumProfilePhotoSourceBytes) {
        setError("Choose an image no larger than 8 MiB.")
        return
      }

      releaseSource()
      const nextUrl = URL.createObjectURL(file)
      objectUrlRef.current = nextUrl
      const probe = new window.Image()
      probe.onload = () => {
        if (
          probe.naturalWidth < minimumSourceSide ||
          probe.naturalHeight < minimumSourceSide
        ) {
          URL.revokeObjectURL(nextUrl)
          objectUrlRef.current = null
          setError("Choose an image at least 128×128 pixels.")
          return
        }
        if (
          probe.naturalWidth * probe.naturalHeight >
          maximumProfilePhotoSourcePixels
        ) {
          URL.revokeObjectURL(nextUrl)
          objectUrlRef.current = null
          setError("Choose an image under 40 megapixels.")
          return
        }
        setMetrics({ height: probe.naturalHeight, width: probe.naturalWidth })
        setSourceUrl(nextUrl)
        setOffset(initialOffset)
        setZoom(1)
        setRotation(0)
        setFlipped(false)
      }
      probe.onerror = () => {
        URL.revokeObjectURL(nextUrl)
        objectUrlRef.current = null
        setError("That image could not be opened.")
      }
      probe.src = nextUrl
    },
    [releaseSource],
  )

  const rotate = useCallback((degrees: number) => {
    setRotation((current) => (current + degrees + 360) % 360)
    setOffset(initialOffset)
  }, [])

  const resetAdjustments = useCallback(() => {
    setOffset(initialOffset)
    setZoom(1)
    setRotation(0)
    setFlipped(false)
  }, [])

  const save = useCallback(() => {
    if (!imageRef.current || !metrics) return
    setError(null)
    showFeedback("updating")
    startTransition(async () => {
      try {
        const blob = await makeCroppedPhoto(
          imageRef.current!,
          metrics,
          clampOffset(offset, metrics, rotation, viewport, zoom),
          rotation,
          flipped,
          viewport,
          zoom,
        )
        const formData = new FormData()
        formData.set(
          "photo",
          new File([blob], "profile-photo.webp", { type: "image/webp" }),
        )
        const result = await updateProfilePhotoAction(formData)
        if (!result.ok) {
          setFeedback(null)
          setError(result.error.fieldErrors?.photo?.[0] ?? result.error.message)
          return
        }
        onUpdated(result.data.photoUrl)
        showFeedback("updated")
        close()
      } catch (caught) {
        setFeedback(null)
        setError(
          caught instanceof Error
            ? caught.message
            : "The photo could not be prepared.",
        )
      }
    })
  }, [
    close,
    flipped,
    metrics,
    offset,
    onUpdated,
    rotation,
    showFeedback,
    viewport,
    zoom,
  ])

  const remove = useCallback(() => {
    startTransition(async () => {
      const result = await deleteProfilePhotoAction()
      if (!result.ok) {
        setError(result.error.message)
        return
      }
      onUpdated(null)
      showFeedback("removed")
      close()
    })
  }, [close, onUpdated, showFeedback])

  const oriented = metrics ? rotatedDimensions(metrics, rotation) : null
  const baseScale =
    oriented && viewport
      ? Math.max(viewport / oriented.width, viewport / oriented.height)
      : 1
  const effectiveOffset = metrics
    ? clampOffset(offset, metrics, rotation, viewport, zoom)
    : initialOffset
  const previewRatio = viewport > 0 ? previewSize / viewport : 38 / 256
  const isModified =
    zoom !== 1 ||
    rotation !== 0 ||
    flipped ||
    effectiveOffset.x !== 0 ||
    effectiveOffset.y !== 0

  const portalTarget =
    typeof document !== "undefined"
      ? (document.getElementById("app-device-viewport") ?? document.body)
      : null

  return (
    <>
      <button
        aria-label={
          currentPhotoUrl ? "Change profile photo" : "Add profile photo"
        }
        className="profile-photo-trigger"
        onClick={() => setOpen(true)}
        type="button"
      >
        <Camera aria-hidden="true" />
      </button>

      {feedback === "updating" ? (
        <span
          aria-live="polite"
          className="profile-photo-feedback profile-photo-feedback--updating"
          role="status"
        >
          <LoaderCircle aria-hidden="true" />
          <span className="sr-only">Updating profile photo</span>
        </span>
      ) : null}

      {(feedback === "updated" || feedback === "removed") && portalTarget
        ? createPortal(
            <div
              className="profile-photo-notice"
              data-kind={feedback}
              data-profile-photo-notice=""
            >
              <div role="status" aria-live="polite">
                <span className="sr-only">
                  {feedback === "updated"
                    ? "Profile photo updated."
                    : "Profile photo removed."}
                </span>
                <span aria-hidden="true" className="profile-photo-notice__icon">
                  {feedback === "updated" ? <Check /> : <Trash2 />}
                </span>
                <span aria-hidden="true" className="profile-photo-notice__text">
                  <b>Photo</b> {feedback === "updated" ? "updated" : "removed"}
                </span>
                {feedback === "updated" ? (
                  <strong aria-hidden="true">Saved</strong>
                ) : null}
              </div>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={() => setFeedback(null)}
              >
                <X aria-hidden="true" />
              </button>
              <span
                aria-hidden="true"
                className="profile-photo-notice__progress"
              />
            </div>,
            portalTarget,
          )
        : null}

      {open && portalTarget
        ? createPortal(
            <div
              aria-labelledby="profile-photo-dialog-title"
              aria-modal="true"
              className="profile-photo-dialog__overlay"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) close()
              }}
              role="dialog"
            >
              <section className="profile-photo-dialog">
                <div
                  aria-hidden="true"
                  className="profile-photo-dialog__grip"
                />
                <header className="profile-photo-dialog__header">
                  <div>
                    <h3 id="profile-photo-dialog-title">Frame it your way</h3>
                    <p>
                      {sourceUrl
                        ? "Drag, pinch, or double-tap to frame."
                        : "Move, zoom, and rotate before saving."}
                    </p>
                  </div>
                  <div className="profile-photo-dialog__head-actions">
                    {sourceUrl && metrics ? (
                      <span
                        aria-hidden="true"
                        className="profile-photo-mini-preview"
                        title="Actual avatar size"
                      >
                        <span
                          style={{
                            transform: `translate(${effectiveOffset.x * previewRatio}px, ${effectiveOffset.y * previewRatio}px)`,
                          }}
                        >
                          <Image
                            alt=""
                            draggable={false}
                            height={metrics.height}
                            src={sourceUrl}
                            style={{
                              height: metrics.height * baseScale * previewRatio,
                              transform: `scale(${flipped ? -zoom : zoom}, ${zoom}) rotate(${rotation}deg)`,
                              width: metrics.width * baseScale * previewRatio,
                            }}
                            unoptimized
                            width={metrics.width}
                          />
                        </span>
                      </span>
                    ) : null}
                    <button
                      aria-label="Close profile photo editor"
                      className="profile-photo-dialog__close"
                      disabled={pending}
                      onClick={close}
                      type="button"
                    >
                      <X aria-hidden="true" />
                    </button>
                  </div>
                </header>

                {sourceUrl && metrics ? (
                  <>
                    <div
                      aria-label="Photo crop area. Drag or use arrow keys to reposition, plus or minus to zoom."
                      className="profile-photo-crop"
                      data-active={dragging || undefined}
                      onDoubleClick={() => {
                        setZoom((current) => (current < 1.5 ? 1.75 : 1))
                      }}
                      onKeyDown={(event) => {
                        const step = event.shiftKey ? 18 : 6
                        if (event.key === "ArrowLeft") {
                          event.preventDefault()
                          setOffset((o) =>
                            clampOffset(
                              { x: o.x - step, y: o.y },
                              metrics,
                              rotation,
                              viewport,
                              zoom,
                            ),
                          )
                        } else if (event.key === "ArrowRight") {
                          event.preventDefault()
                          setOffset((o) =>
                            clampOffset(
                              { x: o.x + step, y: o.y },
                              metrics,
                              rotation,
                              viewport,
                              zoom,
                            ),
                          )
                        } else if (event.key === "ArrowUp") {
                          event.preventDefault()
                          setOffset((o) =>
                            clampOffset(
                              { x: o.x, y: o.y - step },
                              metrics,
                              rotation,
                              viewport,
                              zoom,
                            ),
                          )
                        } else if (event.key === "ArrowDown") {
                          event.preventDefault()
                          setOffset((o) =>
                            clampOffset(
                              { x: o.x, y: o.y + step },
                              metrics,
                              rotation,
                              viewport,
                              zoom,
                            ),
                          )
                        } else if (event.key === "+" || event.key === "=") {
                          event.preventDefault()
                          setZoom((z) => clampZoom(z + 0.15))
                        } else if (event.key === "-") {
                          event.preventDefault()
                          setZoom((z) => clampZoom(z - 0.15))
                        } else if (event.key.toLowerCase() === "r") {
                          event.preventDefault()
                          rotate(90)
                        } else if (event.key.toLowerCase() === "f") {
                          event.preventDefault()
                          setFlipped((v) => !v)
                        }
                      }}
                      onPointerCancel={(event) => {
                        pointersRef.current.delete(event.pointerId)
                        if (pointersRef.current.size < 2) {
                          pinchStartRef.current = null
                        }
                        if (dragRef.current?.pointerId === event.pointerId) {
                          dragRef.current = null
                        }
                        if (pointersRef.current.size === 0) setDragging(false)
                      }}
                      onPointerDown={(event) => {
                        event.currentTarget.setPointerCapture(event.pointerId)
                        pointersRef.current.set(event.pointerId, {
                          x: event.clientX,
                          y: event.clientY,
                        })
                        setDragging(true)
                        if (pointersRef.current.size === 2) {
                          const [a, b] = [...pointersRef.current.values()]
                          if (a && b) {
                            pinchStartRef.current = {
                              distance: Math.max(1, pointerDistance(a, b)),
                              zoom,
                            }
                          }
                          dragRef.current = null
                        } else {
                          dragRef.current = {
                            offset: effectiveOffset,
                            pointerId: event.pointerId,
                            x: event.clientX,
                            y: event.clientY,
                          }
                        }
                      }}
                      onPointerMove={(event) => {
                        if (pointersRef.current.has(event.pointerId)) {
                          pointersRef.current.set(event.pointerId, {
                            x: event.clientX,
                            y: event.clientY,
                          })
                        }
                        if (
                          pointersRef.current.size === 2 &&
                          pinchStartRef.current
                        ) {
                          const [a, b] = [...pointersRef.current.values()]
                          if (a && b) {
                            const scale =
                              pointerDistance(a, b) /
                              pinchStartRef.current.distance
                            setZoom(
                              clampZoom(pinchStartRef.current.zoom * scale),
                            )
                          }
                          return
                        }
                        const drag = dragRef.current
                        if (!drag || drag.pointerId !== event.pointerId) return
                        setOffset(
                          clampOffset(
                            {
                              x: drag.offset.x + event.clientX - drag.x,
                              y: drag.offset.y + event.clientY - drag.y,
                            },
                            metrics,
                            rotation,
                            viewport,
                            zoom,
                          ),
                        )
                      }}
                      onPointerUp={(event) => {
                        pointersRef.current.delete(event.pointerId)
                        if (pointersRef.current.size < 2) {
                          pinchStartRef.current = null
                        }
                        if (dragRef.current?.pointerId === event.pointerId) {
                          dragRef.current = null
                        }
                        if (pointersRef.current.size === 0) setDragging(false)
                        if (
                          event.currentTarget.hasPointerCapture?.(
                            event.pointerId,
                          )
                        ) {
                          event.currentTarget.releasePointerCapture(
                            event.pointerId,
                          )
                        }
                      }}
                      onWheel={(event) => {
                        event.preventDefault()
                        const delta = -event.deltaY * 0.0025
                        setZoom((current) => clampZoom(current + delta))
                      }}
                      ref={cropRef}
                      role="application"
                      tabIndex={0}
                    >
                      <div
                        className="profile-photo-crop__image-frame"
                        style={{
                          transform: `translate(${effectiveOffset.x}px, ${effectiveOffset.y}px)`,
                        }}
                      >
                        <Image
                          alt=""
                          draggable={false}
                          height={metrics.height}
                          ref={imageRef}
                          src={sourceUrl}
                          style={{
                            height: metrics.height * baseScale,
                            transform: `scale(${flipped ? -zoom : zoom}, ${zoom}) rotate(${rotation}deg)`,
                            width: metrics.width * baseScale,
                          }}
                          unoptimized
                          width={metrics.width}
                        />
                      </div>
                      <span
                        aria-hidden="true"
                        className="profile-photo-crop__grid"
                      />
                      <span
                        aria-hidden="true"
                        className="profile-photo-crop__mask"
                      />
                      <span className="sr-only">Circular crop preview</span>
                    </div>

                    <div className="profile-photo-controls">
                      <div className="profile-photo-zoom">
                        <ZoomIn aria-hidden="true" />
                        <label htmlFor="profile-photo-zoom">Zoom</label>
                        <input
                          aria-valuetext={`${Math.round(zoom * 100)} percent`}
                          id="profile-photo-zoom"
                          max={maximumZoom}
                          min={1}
                          onChange={(event) =>
                            setZoom(Number(event.target.value))
                          }
                          step={0.01}
                          type="range"
                          value={zoom}
                        />
                        <output>{Math.round(zoom * 100)}%</output>
                      </div>
                      <div className="profile-photo-transform-buttons">
                        <Button
                          aria-label="Rotate left"
                          onClick={() => rotate(-90)}
                          size="sm"
                          title="Rotate left"
                          type="button"
                          variant="outline"
                        >
                          <RotateCcw aria-hidden="true" />
                        </Button>
                        <Button
                          aria-label="Flip horizontal"
                          aria-pressed={flipped}
                          data-active={flipped || undefined}
                          onClick={() => setFlipped((current) => !current)}
                          size="sm"
                          title="Flip horizontally"
                          type="button"
                          variant="outline"
                        >
                          <FlipHorizontal2 aria-hidden="true" />
                        </Button>
                        <Button
                          aria-label="Reset adjustments"
                          disabled={!isModified}
                          onClick={resetAdjustments}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          Reset
                        </Button>
                        <Button
                          aria-label="Rotate right"
                          onClick={() => rotate(90)}
                          size="sm"
                          title="Rotate right"
                          type="button"
                          variant="outline"
                        >
                          <RotateCw aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </>
                ) : (
                  <button
                    className="profile-photo-picker"
                    data-drop-active={dropActive || undefined}
                    onClick={() => inputRef.current?.click()}
                    onDragEnter={(event) => {
                      event.preventDefault()
                      setDropActive(true)
                    }}
                    onDragLeave={(event) => {
                      if (
                        event.currentTarget.contains(
                          event.relatedTarget as Node,
                        )
                      ) {
                        return
                      }
                      setDropActive(false)
                    }}
                    onDragOver={(event) => {
                      event.preventDefault()
                      setDropActive(true)
                    }}
                    onDrop={(event) => {
                      event.preventDefault()
                      setDropActive(false)
                      chooseFile(event.dataTransfer.files?.[0])
                    }}
                    type="button"
                  >
                    {currentPhotoUrl ? (
                      <Image
                        alt={`${name}'s current profile photo`}
                        className="profile-photo-picker__current"
                        height={96}
                        src={currentPhotoUrl}
                        unoptimized
                        width={96}
                      />
                    ) : (
                      <span className="profile-photo-picker__icon">
                        <ImagePlus aria-hidden="true" />
                      </span>
                    )}
                    <strong>
                      {dropActive ? "Drop photo here" : "Choose a photo"}
                    </strong>
                    <span>JPEG, PNG, or WebP · up to 8 MiB · or drop here</span>
                  </button>
                )}

                <input
                  accept={allowedProfilePhotoSourceTypes.join(",")}
                  className="sr-only"
                  onChange={(event) => {
                    chooseFile(event.target.files?.[0])
                    event.currentTarget.value = ""
                  }}
                  ref={inputRef}
                  type="file"
                />

                {error ? (
                  <p className="profile-photo-dialog__error" role="alert">
                    {error}
                  </p>
                ) : null}

                <footer
                  className={`profile-photo-dialog__footer${
                    sourceUrl
                      ? " profile-photo-dialog__footer--editing"
                      : currentPhotoUrl
                        ? " profile-photo-dialog__footer--with-photo"
                        : ""
                  }`}
                >
                  <div>
                    {currentPhotoUrl && !sourceUrl ? (
                      <Button
                        className="profile-photo-remove"
                        disabled={pending}
                        onClick={remove}
                        type="button"
                        variant="outline"
                      >
                        {pending ? (
                          <LoaderCircle
                            aria-hidden="true"
                            className="animate-spin"
                          />
                        ) : (
                          <Trash2 aria-hidden="true" />
                        )}
                        {pending ? "Removing" : "Remove photo"}
                      </Button>
                    ) : null}
                  </div>
                  <div className="profile-photo-dialog__actions">
                    {sourceUrl ? (
                      <Button
                        className="profile-photo-dialog__secondary"
                        disabled={pending}
                        onClick={() => inputRef.current?.click()}
                        type="button"
                        variant="outline"
                      >
                        Choose another
                      </Button>
                    ) : null}
                    <Button
                      className="profile-photo-dialog__primary"
                      disabled={!sourceUrl || pending}
                      onClick={save}
                      type="button"
                    >
                      {pending ? (
                        <LoaderCircle
                          aria-hidden="true"
                          className="animate-spin"
                        />
                      ) : (
                        <Camera aria-hidden="true" />
                      )}
                      {pending ? "Saving" : "Save photo"}
                    </Button>
                  </div>
                </footer>
              </section>
            </div>,
            portalTarget,
          )
        : null}
    </>
  )
}
