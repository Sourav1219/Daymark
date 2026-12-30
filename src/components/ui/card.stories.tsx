import type { Meta, StoryObj } from "@storybook/nextjs-vite"

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"

const meta = {
  component: Card,
  title: "UI/Card",
} satisfies Meta<typeof Card>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <Card>
      <CardHeader>
        <CardTitle>Date and time</CardTitle>
        <CardDescription>
          Your timezone decides when a day starts and ends.
        </CardDescription>
      </CardHeader>
      <CardContent>Card content sits here.</CardContent>
    </Card>
  ),
}
