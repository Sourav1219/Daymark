import { expect, it } from "vitest"

import { escapeHtml } from "./escape-html"

it("escapes user text and quoted attributes in outgoing email", () => {
  expect(escapeHtml(`<a title="R&D">O'Brien</a>`)).toBe(
    "&lt;a title=&quot;R&amp;D&quot;&gt;O&#39;Brien&lt;/a&gt;",
  )
})
