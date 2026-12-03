/**
 * The selected pill of a segmented control (a grid with `gap-1 p-1`). It slides to the
 * selected option instead of jumping; the options sit above it.
 */
export function SegmentPill({
  count,
  index,
  className,
}: {
  count: number
  index: number
  className: string
}) {
  if (index < 0) return null
  return (
    <span
      aria-hidden="true"
      data-testid="segment-pill"
      data-index={index}
      className={`segment-pill pointer-events-none absolute top-1 bottom-1 left-1 rounded-[11px] ${className}`}
      style={{
        width: `calc((100% - 8px - ${(count - 1) * 4}px) / ${count})`,
        transform: `translateX(calc(${index} * (100% + 4px)))`,
      }}
    />
  )
}
