"use client"

import type { ReactNode } from "react"

import { ArrivalIntro } from "@/components/shell/arrival-intro"
import { BottomTabBar } from "@/components/shell/bottom-tab-bar"
import { CommandMenu } from "@/components/shell/command-menu"
import { NewTaskProvider } from "@/components/shell/new-task-provider"
import { NavigationProgress } from "@/components/shell/navigation-progress"
import { ScrollableMain } from "@/components/shell/scrollable-main"
import { Toaster } from "@/components/ui/sonner"
import { OfflineStatusBar } from "@/features/offline/components/offline-provider"

type AppFrameProps = Readonly<{
  children: ReactNode
  /** The user's time zone, for the New task sheet the bar's + opens. */
  timezone?: string
  userName?: string
}>

export function AppFrame({
  children,
  timezone = "UTC",
  userName = "",
}: AppFrameProps) {
  return (
    <NewTaskProvider timezone={timezone}>
      <div className="device-frame" id="app-device-viewport">
        <a
          className="motion-interactive absolute start-4 top-4 z-[60] -translate-y-24 rounded-control bg-system-blue px-4 py-2 font-semibold text-primary-foreground shadow-float transition-transform focus:translate-y-0"
          href="#main-content"
        >
          Skip to main content
        </a>

        <OfflineStatusBar />
        <NavigationProgress />
        <CommandMenu trigger={false} />

        <ScrollableMain id="main-content" tabIndex={0}>
          {children}
        </ScrollableMain>

        <BottomTabBar />
        <Toaster
          closeButton
          mobileOffset={{ bottom: "calc(var(--app-tabbar-height) + 0.75rem)" }}
          offset={{ bottom: "calc(var(--app-tabbar-height) + 0.75rem)" }}
          position="bottom-center"
          richColors
        />
        <ArrivalIntro timezone={timezone} userName={userName} />
      </div>
    </NewTaskProvider>
  )
}
