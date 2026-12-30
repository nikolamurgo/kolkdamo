import { useTranslation } from 'react-i18next'
import { todayIso } from '../../shared/dates'
import { formatEur } from '../../shared/money'
import { isLanguage, localeFor, type Language } from '../i18n'

function languageOf(value: string): Language {
  return isLanguage(value) ? value : 'sl'
}

/** Calendar dates are formatted in UTC so a YYYY-MM-DD never shifts by a day. */
function asUtc(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00Z`)
}

/** "27. 11." (sl) or "27 Nov" (en), for receipt cards. */
export function formatShortDate(isoDate: string, lang: Language): string {
  return new Intl.DateTimeFormat(localeFor(lang), {
    day: 'numeric',
    month: lang === 'sl' ? 'numeric' : 'short',
    timeZone: 'UTC',
  }).format(asUtc(isoDate))
}

/** "1. 12. 2026" (sl) or "1 Dec 2026" (en). */
export function formatLongDate(isoDate: string, lang: Language): string {
  return new Intl.DateTimeFormat(localeFor(lang), {
    day: 'numeric',
    month: lang === 'sl' ? 'numeric' : 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(asUtc(isoDate))
}

/** "Ponedeljek, 30. 11. 2026" (sl) or "Monday, 30 Nov 2026" (en), for the receipt detail. */
export function formatWeekdayDate(isoDate: string, lang: Language): string {
  const text = new Intl.DateTimeFormat(localeFor(lang), {
    weekday: 'long',
    day: 'numeric',
    month: lang === 'sl' ? 'numeric' : 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(asUtc(isoDate))
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/** 1240 → "12,40" (sl) or "12.40" (en), as a person would type it. */
export function amountText(cents: number, lang: Language): string {
  const text = (cents / 100).toFixed(2)
  return lang === 'sl' ? text.replace('.', ',') : text
}

/** The calendar day (in Ljubljana) of a stored timestamp such as `settled_at`. */
export function dayOf(timestamp: string): string {
  return todayIso(new Date(timestamp))
}

/** Formatters for the current UI language. */
export function useFormat() {
  const { i18n } = useTranslation()
  const lang = languageOf(i18n.language)
  return {
    lang,
    money: (cents: number) => formatEur(cents, lang),
    shortDate: (isoDate: string) => formatShortDate(isoDate, lang),
    longDate: (isoDate: string) => formatLongDate(isoDate, lang),
    weekdayDate: (isoDate: string) => formatWeekdayDate(isoDate, lang),
  }
}
