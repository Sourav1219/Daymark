import { definePreview } from "@storybook/nextjs-vite"
import addonDocs from "@storybook/addon-docs"

// The same global styles the app loads, so components look identical here.
import "../src/app/globals.css"

/** Phone sizes used when designing Traketo; "appFrame" is the desktop frame. */
const viewports = {
  appFrame: {
    name: "App frame (desktop) 416 × 920",
    styles: { height: "920px", width: "416px" },
    type: "mobile",
  },
  iphone15Pro: {
    name: "iPhone 15 Pro 393 × 852",
    styles: { height: "852px", width: "393px" },
    type: "mobile",
  },
  smallAndroid: {
    name: "Small Android 360 × 800",
    styles: { height: "800px", width: "360px" },
    type: "mobile",
  },
  smallPhone: {
    name: "Small phone 320 × 568",
    styles: { height: "568px", width: "320px" },
    type: "mobile",
  },
} as const

export default definePreview({
  addons: [addonDocs()],
  initialGlobals: { viewport: { isRotated: false, value: "iphone15Pro" } },
  parameters: {
    controls: {
      matchers: {
        color: /(background|color)$/i,
        date: /Date$/i,
      },
    },
    layout: "padded",
    viewport: { options: viewports },
  },
})
