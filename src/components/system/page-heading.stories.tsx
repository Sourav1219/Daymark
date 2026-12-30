import type { Meta, StoryObj } from "@storybook/nextjs-vite"

import { PageHeading } from "@/components/system/page-heading"
import { Badge } from "@/components/ui/badge"

const meta = {
  args: {
    description:
      "Tune dates, reminders, and offline access around your routine.",
    eyebrow: "Settings",
    title: "Settings",
  },
  component: PageHeading,
  title: "System/PageHeading",
} satisfies Meta<typeof PageHeading>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const WithActions: Story = {
  args: { actions: <Badge variant="outline">12 visible</Badge> },
}
