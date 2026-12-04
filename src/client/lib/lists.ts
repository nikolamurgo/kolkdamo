import { todayIso } from '../../shared/dates'
import { daysUntil, MAX_LIST_QUANTITY, roundQuantity, type ListUnit } from '../../shared/lists'
import { localeFor, type Language } from '../i18n'
import { formatShortDate } from './format'

/** "0,5" or "0.5" → 0.5; up to 9999 with three decimals. Null when it isn't an amount. */
export function parseQuantity(input: string): number | null {
  const text = input.replace(/\s/g, '')
  const match = /^(\d{1,4})(?:[.,](\d{0,3}))?$/.exec(text)
  if (!match) return null
  const value = roundQuantity(Number(`${match[1]}.${match[2] || '0'}`))
  return value > 0 && value <= MAX_LIST_QUANTITY ? value : null
}

/** 0.5 → "0,5" (sl) or "0.5" (en), with no thousands separator so it reads as typed. */
export function quantityText(quantity: number, lang: Language): string {
  return new Intl.NumberFormat(localeFor(lang), {
    maximumFractionDigits: 3,
    useGrouping: false,
  }).format(quantity)
}

/** "sre, 3. 12." (sl) or "Wed 3 Dec" (en). */
export function weekdayShortDate(isoDate: string, lang: Language): string {
  const weekday = new Intl.DateTimeFormat(localeFor(lang), {
    weekday: 'short',
    timeZone: 'UTC',
  })
    .format(new Date(`${isoDate}T00:00:00Z`))
    .replace(/\.$/, '')
  return lang === 'sl'
    ? `${weekday}, ${formatShortDate(isoDate, lang)}`
    : `${weekday} ${formatShortDate(isoDate, lang)}`
}

export type DueInfo = {
  /** Days from today: 0 today, 1 tomorrow, negative once it has passed. */
  days: number
  /** Today, tomorrow or past: shown in solid red. Later: a light red pill. */
  urgent: boolean
}

export function dueInfo(dueDate: string, today = todayIso()): DueInfo {
  const days = daysUntil(dueDate, today)
  return { days, urgent: days <= 1 }
}

export type { ListUnit }

/** The i18n key of a unit ("pak." has a dot, which i18next would read as a path). */
export function unitKey(unit: ListUnit): string {
  return `units.${unit === 'pak.' ? 'pak' : unit}`
}
