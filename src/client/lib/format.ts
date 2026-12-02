import { useTranslation } from 'react-i18next'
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

/** Formatters for the current UI language. */
export function useFormat() {
  const { i18n } = useTranslation()
  const lang = languageOf(i18n.language)
  return {
    lang,
    money: (cents: number) => formatEur(cents, lang),
    shortDate: (isoDate: string) => formatShortDate(isoDate, lang),
    longDate: (isoDate: string) => formatLongDate(isoDate, lang),
  }
}
