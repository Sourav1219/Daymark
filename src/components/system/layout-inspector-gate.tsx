/**
 * Loads the development layout inspector only in `next dev`. The import sits
 * inside a branch that is constant-false in production builds, so the
 * inspector's code is left out of the production bundle entirely. It is also
 * off for the scripted browser suite, which runs against the dev server.
 */
export async function LayoutInspectorGate() {
  if (
    process.env.NODE_ENV !== "development" ||
    process.env.NEXT_PUBLIC_E2E_TEST_MODE === "true"
  ) {
    return null
  }

  const { LayoutInspector } =
    await import("@/components/system/layout-inspector")
  return <LayoutInspector />
}
