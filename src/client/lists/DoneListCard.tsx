import { CircleCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ListSummary } from '../../shared/schemas'
import { dayOf, useFormat } from '../lib/format'
import { setNavDirection } from '../navigation'

/** A finished list in Zaključeni: when it was finished and whether its receipt was added. */
export function DoneListCard({ list }: { list: ListSummary }) {
  const { t } = useTranslation()
  const { shortDate } = useFormat()
  const date = list.finishedAt ? shortDate(dayOf(list.finishedAt)) : ''

  return (
    <Link
      onClick={() => setNavDirection('forward')}
      to={`/lists/${encodeURIComponent(list.id)}`}
      className="press flex items-center gap-3 rounded-[20px] bg-card px-4 py-3.5 text-ink no-underline shadow-[0_1px_2px_rgb(0_0_0_/_0.04)] outline-none focus-visible:ring-2 focus-visible:ring-ink"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[12px] bg-brand-tint text-brand">
        <CircleCheck size={20} aria-hidden="true" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-base font-bold">{list.title}</span>
        <span className="truncate text-[13px] text-ink-muted">
          {list.receiptId
            ? t('lists.done.cardWithReceipt', { date })
            : t('lists.done.card', { date })}
        </span>
      </span>
    </Link>
  )
}
