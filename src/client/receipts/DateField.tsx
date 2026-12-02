import { Calendar, DatePicker } from '@heroui/react'
import { parseDate, type CalendarDate } from '@internationalized/date'
import { CalendarDays } from 'lucide-react'
import { Group, I18nProvider } from 'react-aria-components'
import { useTranslation } from 'react-i18next'
import { MIN_DATE, todayIso } from '../../shared/dates'
import { localeFor } from '../i18n'
import { useFormat } from '../lib/format'

function previousDay(isoDate: string): string {
  return parseDate(isoDate).subtract({ days: 1 }).toString()
}

/**
 * The expense date: the whole field is a button showing "Danes, 1. 12. 2026",
 * and opens a calendar. Days after today can't be picked.
 */
export function DateField({
  id,
  value,
  onChange,
}: {
  id: string
  value: string
  onChange: (isoDate: string) => void
}) {
  const { t } = useTranslation()
  const { lang, longDate } = useFormat()
  const today = todayIso()
  const min = parseDate(MIN_DATE)
  const max = parseDate(today)

  const label =
    value === today
      ? t('manual.today', { date: longDate(value) })
      : value === previousDay(today)
        ? t('manual.yesterday', { date: longDate(value) })
        : longDate(value)

  return (
    <I18nProvider locale={localeFor(lang)}>
      <DatePicker
        aria-labelledby={`${id}-label`}
        value={parseDate(value)}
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
            aria-label={`${t('manual.date')}: ${label}. ${t('manual.chooseDate')}`}
            className="flex h-12 w-full items-center justify-between gap-2 rounded-[14px] border-[1.5px] border-[#d4d4d8] bg-[#fafafa] px-3.5 text-left text-base font-semibold text-ink outline-none data-[focus-visible]:border-brand data-[focus-visible]:ring-4 data-[focus-visible]:ring-[#d1fae5] data-[pressed]:bg-page"
          >
            <span className="truncate">{label}</span>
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
