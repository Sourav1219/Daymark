import type { Meta, StoryObj } from "@storybook/nextjs-vite"
import { useState } from "react"

import "@/app/styles/progress-page.css"

import { MeterFill } from "@/features/progression/components/meter-fill"
import { Button } from "@/components/ui/button"

const meta = {
  args: { percent: 64 },
  argTypes: { percent: { control: { max: 100, min: 0, type: "range" } } },
  component: MeterFill,
  title: "Progress/MeterFill",
} satisfies Meta<typeof MeterFill>

export default meta
type Story = StoryObj<typeof meta>

/** Compact bar, as used for the daily and weekly goals. */
export const Compact: Story = {
  render: ({ percent }) => (
    <div
      aria-label="Daily goal"
      aria-valuemax={100}
      aria-valuemin={0}
      aria-valuenow={percent}
      className="progress-meter progress-meter--compact"
      role="progressbar"
      style={{ ["--pace-fg" as string]: "#2f6bf6" }}
    >
      <MeterFill percent={percent} />
    </div>
  ),
}

/** Click the button to jump to another value and watch it glide. */
export const GlidesToNewValue: Story = {
  render: function Render() {
    const [percent, setPercent] = useState(20)
    return (
      <div className="grid gap-4">
        <div
          aria-valuemax={100}
          aria-valuemin={0}
          aria-valuenow={percent}
          className="progress-meter progress-meter--compact"
          role="progressbar"
          style={{ ["--pace-fg" as string]: "#2f6bf6" }}
        >
          <MeterFill percent={percent} />
        </div>
        <Button onClick={() => setPercent(percent >= 80 ? 20 : percent + 30)}>
          Earn points ({percent}%)
        </Button>
      </div>
    )
  },
}
