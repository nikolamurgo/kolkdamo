import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { ListSummary, Person } from '../../shared/schemas'
import { genderOf } from '../lib/people'
import { setNavDirection } from '../navigation'
import { DuePill } from './DuePill'

/**
 * One active list: title, who made it (or that the other person is in it right now),
 * the due date, and how much is in the basket.
 */
export function ListCard({
  list,
  me,
  partner,
  partnerHere = false,
}: {
  list: ListSummary
  me: Person
  partner: Person | null
  /** The other person has this list open right now. */
  partnerHere?: boolean
}) {
  const { t } = useTranslation()
  const creator = list.createdBy === me.id ? me : partner
  const share = list.itemCount === 0 ? 0 : list.checkedCount / list.itemCount

  return (
    <Link
      onClick={() => setNavDirection('forward')}
      to={`/lists/${encodeURIComponent(list.id)}`}
      className="press flex flex-col gap-3 rounded-[20px] bg-card p-4 text-ink no-underline shadow-[0_1px_2px_rgb(0_0_0_/_0.04)] outline-none focus-visible:ring-2 focus-visible:ring-ink"
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-col gap-1">
          <h3 className="m-0 truncate text-lg font-bold">{list.title}</h3>
          {partnerHere && partner ? (
            <span
              data-testid="partner-here"
              className="appear flex min-w-0 items-center gap-1.5 text-[13px] text-ink-muted"
            >
              <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-live" />
              <span className="truncate">
                {t('lists.live.partnerHere', { name: partner.name })}
              </span>
            </span>
          ) : (
            <span className="truncate text-[13px] text-ink-muted">
              {t('lists.addedBy', { context: genderOf(creator), name: creator?.name ?? '' })}
            </span>
          )}
        </div>
        {list.dueDate && <DuePill dueDate={list.dueDate} />}
      </div>
      <div className="flex flex-col gap-1.5">
        <div
          role="progressbar"
          aria-label={t('lists.basketLabel')}
          aria-valuemin={0}
          aria-valuemax={list.itemCount}
          aria-valuenow={list.checkedCount}
          className="h-2 overflow-hidden rounded-full bg-page"
        >
          <div
            className="h-full origin-left rounded-full bg-brand transition-transform duration-500 ease-[var(--ease-ios)]"
            style={{ transform: `scaleX(${share})` }}
          />
        </div>
        <span className="text-[13px] text-ink-muted">
          {list.itemCount === 0
            ? t('lists.emptyProgress')
            : t('lists.progress', { done: list.checkedCount, count: list.itemCount })}
        </span>
      </div>
    </Link>
  )
}
