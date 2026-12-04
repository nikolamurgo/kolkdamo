import { Calendar, DatePicker } from '@heroui/react'
import { parseDate, type CalendarDate } from '@internationalized/date'
import { CalendarDays } from 'lucide-react'
import { Group, I18nProvider } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { MIN_DATE, todayIso } from '../../shared/dates'
import { addDays, MAX_DUE_DAYS_AHEAD } from '../../shared/lists'
import { localeFor } from '../i18n'
import { useFormat } from '../lib/format'

/**
 * A date field: the whole field is a button showing "Danes, 1. 12. 2026", and opens a
 * calendar. An expense date (`past`) can't be after today; a list's due date (`due`) can't
 * be before today, and may be empty.
 */
export function DateField({
  id,
  value,
  onChange,
  kind = 'past',
  placeholder,
}: {
  id: string
  value: string | null
  onChange: (isoDate: string) => void
  kind?: 'past' | 'due'
  /** Shown when there is no date yet. */
  placeholder?: string
}) {
  const { t } = useTranslation()
  const { lang, longDate } = useFormat()
  const today = todayIso()
  const min = parseDate(kind === 'past' ? MIN_DATE : today)
  const max = parseDate(kind === 'past' ? today : addDays(today, MAX_DUE_DAYS_AHEAD))

  const label =
    value === null
      ? (placeholder ?? '')
      : value === today
        ? t('manual.today', { date: longDate(value) })
        : value === addDays(today, -1)
          ? t('manual.yesterday', { date: longDate(value) })
          : value === addDays(today, 1)
            ? t('manual.tomorrow', { date: longDate(value) })
            : longDate(value)
  const name = kind === 'past' ? t('manual.date') : t('lists.due')

  return (
    <I18nProvider locale={localeFor(lang)}>
      <DatePicker
        aria-labelledby={`${id}-label`}
        value={value === null ? null : parseDate(value)}
        minValue={min}
        maxValue={max}
        onChange={(next: CalendarDate | null) => {
          if (next) onChange(next.toString())
        }}
        className="w-full"
      >
        {/* The calendar opens under this group, so the button fills it. */}
        <Group className="w-full">
          <DatePicker.Trigger
            id={id}
            aria-label={`${name}: ${label}. ${t('manual.chooseDate')}`}
            className="flex h-12 w-full items-center justify-between gap-2 rounded-[14px] border-[1.5px] border-[#d4d4d8] bg-[#fafafa] px-3.5 text-left text-base font-semibold text-ink outline-none data-[focus-visible]:border-brand data-[focus-visible]:ring-4 data-[focus-visible]:ring-[#d1fae5] data-[pressed]:bg-page"
          >
            <span className={`truncate ${value === null ? 'font-medium text-[#a1a1aa]' : ''}`}>
              {label}
            </span>
            <CalendarDays size={20} className="shrink-0 text-ink-muted" aria-hidden="true" />
          </DatePicker.Trigger>
        </Group>
        <DatePicker.Popover className="max-w-[calc(100vw-32px)]">
          {/* The limits are repeated here: the calendar does not take them from the picker. */}
          <Calendar aria-label={t('manual.chooseDate')} minValue={min} maxValue={max}>
            <Calendar.Header>
              <Calendar.Heading />
              <Calendar.NavButton slot="previous" aria-label={t('manual.previousMonth')} />
              <Calendar.NavButton slot="next" aria-label={t('manual.nextMonth')} />
            </Calendar.Header>
            <Calendar.Grid>
              <Calendar.GridHeader>
                {(day) => <Calendar.HeaderCell>{day}</Calendar.HeaderCell>}
              </Calendar.GridHeader>
              <Calendar.GridBody>{(date) => <Calendar.Cell date={date} />}</Calendar.GridBody>
            </Calendar.Grid>
          </Calendar>
        </DatePicker.Popover>
      </DatePicker>
    </I18nProvider>
  )
}
