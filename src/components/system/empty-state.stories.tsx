import type { Meta, StoryObj } from "@storybook/nextjs-vite"

import { EmptyState } from "@/components/system/empty-state"
import { Button } from "@/components/ui/button"

const meta = {
  args: {
    description: "Completed tasks gather here and can be reopened any time.",
    title: "No tasks have been completed",
  },
  component: EmptyState,
  title: "System/EmptyState",
} satisfies Meta<typeof EmptyState>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithAction: Story = {
  args: { action: <Button>Create task</Button> },
}

export const Trash: Story = { args: { variant: "trash" } }
