import "server-only"

import { and, eq, isNotNull, ne } from "drizzle-orm"

import type { DatabaseExecutor } from "@/db/client"
import { accounts } from "@/db/schema"

export async function hasAccountPassword(
  database: DatabaseExecutor,
  userId: string,
): Promise<boolean> {
  const [account] = await database
    .select({ id: accounts.id })
    .from(accounts)
    .where(
      and(
        eq(accounts.userId, userId),
        isNotNull(accounts.password),
        ne(accounts.password, ""),
      ),
    )
    .limit(1)
  return Boolean(account)
}
