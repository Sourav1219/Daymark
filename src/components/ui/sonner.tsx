"use client"

import { useAppearance } from "@/components/system/appearance-provider"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import {
  CircleCheckIcon,
  InfoIcon,
  TriangleAlertIcon,
  OctagonXIcon,
  Loader2Icon,
} from "lucide-react"

const Toaster = ({ ...props }: ToasterProps) => {
  const { dark } = useAppearance()
  return (
    <Sonner
      theme={dark ? "dark" : "light"}
      className="toaster group"
      icons={{
        success: <CircleCheckIcon className="size-4" />,
        info: <InfoIcon className="size-4" />,
        warning: <TriangleAlertIcon className="size-4" />,
        error: <OctagonXIcon className="size-4" />,
        loading: <Loader2Icon className="size-4 animate-spin" />,
      }}
      style={
        {
          "--normal-bg": "var(--surface-overlay)",
          "--normal-text": "var(--popover-foreground)",
          "--normal-border": "var(--border-soft)",
          "--success-bg": dark ? "#222224" : "#ecfdf3",
          "--success-border": dark ? "#414145" : "#86efac",
          "--success-text": dark ? "#76e3b0" : "#116329",
          "--info-bg": dark ? "#222224" : "#eff6ff",
          "--info-border": dark ? "#414145" : "#bfdbfe",
          "--info-text": dark ? "#9abaff" : "#1e40af",
          "--warning-bg": dark ? "#222224" : "#fffbeb",
          "--warning-border": dark ? "#414145" : "#fde68a",
          "--warning-text": dark ? "#ffbd72" : "#854d0e",
          "--error-bg": dark ? "#222224" : "#fff1f2",
          "--error-border": dark ? "#414145" : "#fecdd3",
          "--error-text": dark ? "#ff9599" : "#9f1239",
          "--border-radius": "var(--shape-control-radius)",
        } as React.CSSProperties
      }
      toastOptions={{
        classNames: {
          toast: "cn-toast",
        },
      }}
      {...props}
    />
  )
}

export { Toaster }
