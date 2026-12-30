const entities: Record<string, string> = {
  "&": "&amp;",
  "'": "&#39;",
  '"': "&quot;",
  "<": "&lt;",
  ">": "&gt;",
}

export function escapeHtml(value: string): string {
  return value.replace(
    /[&<>"']/gu,
    (character) => entities[character] ?? character,
  )
}
