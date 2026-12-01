/** The coin symbol: two halves, the right one slightly lower, turned 18°. */
export function LogoSymbol({ size = 104, className }: { size?: number; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="11 10.5 42 43"
      aria-hidden="true"
      className={className}
    >
      <g transform="rotate(18 32 32)">
        <path d="M29.5 11.5 A19 19 0 0 0 29.5 49.5 Z" fill="#FFFFFF" />
        <path d="M34.5 14.5 A19 19 0 0 1 34.5 52.5 Z" fill="#6EE7B7" />
      </g>
    </svg>
  )
}
