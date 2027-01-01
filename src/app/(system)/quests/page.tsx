import { redirect } from "next/navigation"

export default async function LegacyTasks({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>
}) {
  const { view } = await searchParams
  redirect(view === "trash" ? "/trash" : "/today")
}
