"use client"

import { useEffect, useMemo, useState, useTransition } from "react"

import { useRouter } from "next/navigation"
import { ChevronRight, CircleCheck, Globe, Info, Search, X } from "lucide-react"
import { toast } from "sonner"
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { confirmOnboardingTimezoneAction } from "@/features/onboarding/application/actions"
import { updateTimezoneAction } from "@/features/reminders/application/actions"
import {
  modernTimezone,
  timezoneOffsetLabel,
} from "@/features/reminders/domain/timezone"
import type { TimezoneChangeNotice } from "./timezone-changed-notice"

function display(zone: string) {
  return modernTimezone(zone).replaceAll("_", " ")
}
function city(zone: string) {
  return display(zone).split("/").at(-1) ?? zone
}

function Preview({ zone, now }: { zone: string; now: Date }) {
  const time = now
    .toLocaleTimeString("en-US", {
      timeZone: zone,
      hour: "numeric",
      minute: "2-digit",
    })
    .split(/\s+/u)
  return (
    <span className="tz-preview" key={zone}>
      <span className="tz-globe">
        <Globe size={21} />
      </span>
      <span>
        <b>{city(zone)}</b>
        <small>{timezoneOffsetLabel(zone, now)}</small>
      </span>
      <span className="time">
        <b>
          {time[0]} <em>{time[1]}</em>
        </b>
        <small>
          {now.toLocaleDateString("en-GB", {
            timeZone: zone,
            weekday: "short",
            day: "numeric",
            month: "short",
          })}
        </small>
      </span>
    </span>
  )
}
function ZonePicker({
  device,
  selected,
  onSelect,
  now,
  disabled,
}: {
  device: string
  selected: string
  onSelect: (zone: string) => void
  now: Date
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState("")
  const [limit, setLimit] = useState(24)
  const zones = useMemo(() => {
    const names =
      typeof Intl.supportedValuesOf === "function"
        ? Intl.supportedValuesOf("timeZone")
        : []
    return Array.from(
      new Set(
        [...names, "UTC", selected, device].filter(Boolean).map(modernTimezone),
      ),
    ).sort((a, b) => city(a).localeCompare(city(b)))
  }, [selected, device])
  const search = query.trim().replaceAll("_", " ").toLowerCase()
  const matches = zones.filter((zone) =>
    search
      ? display(zone).toLowerCase().includes(search)
      : zone !== modernTimezone(device),
  )
  if (search) {
    const startsWithQuery = (zone: string) =>
      Number(city(zone).toLowerCase().startsWith(search))
    matches.sort((a, b) => startsWithQuery(b) - startsWithQuery(a))
  }
  function row(zone: string) {
    const checked = modernTimezone(zone) === modernTimezone(selected)
    return (
      <button
        key={zone}
        className={checked ? "loc sel" : "loc"}
        aria-pressed={checked}
        onClick={() => {
          onSelect(zone)
          setOpen(false)
        }}
      >
        <span>
          <strong>{city(zone)}</strong>
          <small>{display(zone)}</small>
        </span>
        <span>
          <b>
            {now.toLocaleTimeString("en-US", {
              timeZone: zone,
              hour: "numeric",
              minute: "2-digit",
            })}
          </b>
          <small>{timezoneOffsetLabel(zone, now)}</small>
        </span>
        {checked ? <CircleCheck size={19} /> : <i aria-hidden="true" />}
      </button>
    )
  }
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        setOpen(value)
        setQuery("")
        setLimit(24)
      }}
    >
      <DialogTrigger
        className="zone"
        aria-label={`Selected time zone: ${display(selected)}. Change time zone`}
        disabled={disabled}
      >
        <Preview zone={selected} now={now} />
        <ChevronRight size={18} />
      </DialogTrigger>
      {open && (
        <DialogContent
          className="tz-city"
          overlayClassName="tz-overlay"
          portalContainer={document.getElementById("app-device-viewport")}
          aria-describedby={undefined}
        >
          <div className="grip" />
          <header>
            <DialogTitle>Choose a time zone</DialogTitle>
            <button aria-label="Close" onClick={() => setOpen(false)}>
              <X size={17} />
            </button>
          </header>
          <label className="search">
            <Search size={18} />
            <input
              type="search"
              aria-label="Search city or time zone"
              placeholder="Search city or time zone"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setLimit(24)
              }}
            />
          </label>
          <div className="results" key={search}>
            {!search && device && (
              <>
                <h3>On this device</h3>
                {row(device)}
              </>
            )}
            <h3>{search ? "Results" : "All time zones"}</h3>
            {matches.length ? (
              <section>{matches.slice(0, limit).map(row)}</section>
            ) : (
              <p role="status">No matching time zones.</p>
            )}
            {matches.length > limit && (
              <button className="more" onClick={() => setLimit(limit + 24)}>
                Show more
              </button>
            )}
          </div>
        </DialogContent>
      )}
    </Dialog>
  )
}

export function TimezoneSettings({
  manual,
  timezone,
  version,
  onSaved,
}: Readonly<{
  manual: boolean
  timezone: string
  version: number
  onSaved: (change?: TimezoneChangeNotice) => void
}>) {
  const router = useRouter()
  const [busy, startSave] = useTransition()
  const [fixed, setFixed] = useState(manual)
  const [selected, setSelected] = useState(timezone)
  const [device, setDevice] = useState("")
  const [time, setTime] = useState(() => Date.now())
  const [error, setError] = useState("")
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>
    function tick() {
      clearTimeout(timer)
      if (document.hidden) return
      const current = Date.now()
      setTime(current)
      setDevice(Intl.DateTimeFormat().resolvedOptions().timeZone || "")
      timer = setTimeout(tick, 60000 - (current % 60000))
    }
    tick()
    document.addEventListener("visibilitychange", tick)
    return () => {
      clearTimeout(timer)
      document.removeEventListener("visibilitychange", tick)
    }
  }, [])
  const now = new Date(time)
  const zone = fixed ? selected : device || timezone
  const changed =
    fixed !== manual || modernTimezone(zone) !== modernTimezone(timezone)
  function save() {
    setError("")
    startSave(async () => {
      const data = new FormData()
      data.set("timezone", zone)
      data.set("expectedVersion", String(version))
      const result = fixed
        ? await updateTimezoneAction(null, data)
        : await confirmOnboardingTimezoneAction({
            expectedVersion: version,
            timezone: zone,
          })
      if (!result?.ok) {
        setError(result?.error.message ?? "Unable to save the time zone.")
        return
      }
      const change: TimezoneChangeNotice = {
        fromTimezone: timezone,
        mode: fixed ? "manual" : "device",
        toTimezone: zone,
      }
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
      if (reduced) {
        toast.success(
          fixed ? "Time zone saved." : "Time zone now follows this device.",
        )
        onSaved()
      } else {
        onSaved(change)
      }
      router.refresh()
    })
  }
  return (
    <div className="tz">
      <button
        className="auto"
        role="switch"
        aria-label="Use device time zone"
        aria-checked={!fixed}
        disabled={busy}
        onClick={() => {
          setFixed(!fixed)
          setError("")
        }}
      >
        <span>
          Use device time zone
          <small>
            {fixed ? "Tap the city to change it." : "Updates when you travel."}
          </small>
        </span>
        <span aria-hidden="true" className="switcher" />
      </button>
      {fixed ? (
        <ZonePicker
          selected={selected}
          device={device}
          disabled={busy}
          now={now}
          onSelect={(value) => {
            setSelected(value)
            setError("")
          }}
        />
      ) : (
        <div className="zone">
          <Preview zone={zone} now={now} />
        </div>
      )}
      <p className="note">
        <Info size={15} />
        Applies to tasks, reminders and streaks.
      </p>
      {error && (
        <p role="alert" className="text-danger">
          {error}
        </p>
      )}
      <button
        className="save"
        disabled={busy || !changed || (!fixed && !device)}
        onClick={save}
      >
        {busy ? "Saving…" : "Save time zone"}
      </button>
    </div>
  )
}
