import type { Meta, StoryObj } from "@storybook/nextjs-vite"
import { Plus } from "lucide-react"

import { Button } from "@/components/ui/button"

const meta = {
  args: { children: "Create task" },
  component: Button,
  title: "UI/Button",
} satisfies Meta<typeof Button>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Variants: Story = {
  render: () => (
    <div className="flex flex-wrap gap-3">
      {(
        [
          "default",
          "secondary",
          "outline",
          "ghost",
          "destructive",
          "link",
        ] as const
      ).map((variant) => (
        <Button key={variant} variant={variant}>
          {variant}
        </Button>
      ))}
    </div>
  ),
}

export const Sizes: Story = {
  render: () => (
    <div className="flex flex-wrap items-center gap-3">
      <Button size="xs">xs</Button>
      <Button size="sm">sm</Button>
      <Button>default</Button>
      <Button size="lg">lg</Button>
      <Button aria-label="Add" size="icon">
        <Plus />
      </Button>
    </div>
  ),
}

export const Disabled: Story = { args: { disabled: true } }
