// Local test databases follow CI naming. Other scratch targets require an explicit name match.
export function assertDisposableDatabase(value: string) {
  const url = new URL(value)
  const name = url.pathname.slice(1)
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (
    !["postgresql:", "postgres:"].includes(url.protocol) ||
    !/^[a-zA-Z0-9_-]+$/.test(name) ||
    ["postgres", "template0", "template1"].includes(name) ||
    [...url.searchParams.keys()].some((key) =>
      ["dbname", "database", "host", "hostaddr", "service"].includes(
        key.toLowerCase(),
      ),
    ) ||
    (!(local && name.endsWith("_test")) &&
      process.env.TRAKETO_DISPOSABLE_DATABASE !== name)
  )
    throw new Error(
      "Refusing destructive checks. Use a local database ending in _test or explicitly confirm the scratch database name with TRAKETO_DISPOSABLE_DATABASE.",
    )
}
