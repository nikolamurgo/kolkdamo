import { CalendarDays } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useFormat } from '../lib/format'
import { dueInfo, weekdayShortDate } from '../lib/lists'

/**
 * "Rok: jutri" in a red pill: solid when the list is due today, tomorrow or has passed,
 * light otherwise. On the list itself (`withDate`) the date is added to "danes"/"jutri".
 */
export function DuePill({ dueDate, withDate = false }: { dueDate: string; withDate?: boolean }) {
  const { t } = useTranslation()
  const { lang } = useFormat()
  const { days, urgent } = dueInfo(dueDate)
  const date = weekdayShortDate(dueDate, lang)
  const relative =
    days === 0
      ? t('lists.dueToday')
      : days === 1
        ? t('lists.dueTomorrow')
        : days === -1
          ? t('lists.dueYesterday')
          : null
  const text = relative
    ? withDate
      ? `${relative} · ${date}`
      : relative
    : t('lists.dueOn', { date })

  return (
    <span
      data-testid="due-pill"
      data-urgent={urgent || undefined}
      className={[
        'flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold transition-colors duration-300',
        urgent ? 'bg-due text-white' : 'bg-due-tint text-due-text',
      ].join(' ')}
    >
      {withDate && <CalendarDays size={14} strokeWidth={2.4} aria-hidden="true" />}
      {text}
    </span>
  )
}
