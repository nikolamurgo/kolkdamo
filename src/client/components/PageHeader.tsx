import type { ReactNode } from 'react'

/**
 * The large title of a tab. The small line above it is always there (empty when a page
 * has none), so the title sits at the same height on every tab and doesn't jump.
 */
export function PageHeader({
  title,
  eyebrow,
  action,
}: {
  title: string
  eyebrow?: string
  action?: ReactNode
}) {
  return (
    <header className="flex items-end justify-between gap-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span aria-hidden={eyebrow ? undefined : true} className="text-sm text-ink-muted">
          {eyebrow ?? ' '}
        </span>
        <h1 className="m-0 text-[32px] leading-[1.1] font-extrabold tracking-tight text-balance">
          {title}
        </h1>
      </div>
      {action}
    </header>
  )
}
