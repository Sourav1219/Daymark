/**
 * A skeleton bar placed inside the real text element it stands in for
 * (an h1, a p, a strong): it sits on its own line box, so it keeps that
 * text's exact height and the page fills in rather than jumps. Styles are
 * in route-loading.css, loaded for every signed-in page.
 */
export function SkeletonLine({ width }: Readonly<{ width: string }>) {
  return (
    <span aria-hidden="true" className="skeleton-line">
      <span className="skeleton-line__bar" style={{ width }} />
    </span>
  )
}
