import { EmptyState } from '@heroui/react'
import type { LucideIcon } from 'lucide-react'

export function EmptyPage({
  icon: Icon,
  title,
  body,
}: {
  icon: LucideIcon
  title: string
  body: string
}) {
  return (
    <EmptyState className="appear rounded-[20px] bg-card px-6 py-12 text-center">
      <div className="flex flex-col items-center gap-3">
        <span className="flex size-14 items-center justify-center rounded-2xl bg-brand-tint text-brand">
          <Icon size={28} aria-hidden="true" />
        </span>
        <h2 className="m-0 text-lg font-bold text-ink">{title}</h2>
        <p className="m-0 max-w-[28ch] text-[15px] text-ink-muted">{body}</p>
      </div>
    </EmptyState>
  )
}
