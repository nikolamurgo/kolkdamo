import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import en from './en.json'
import sl from './sl.json'

export const LANGUAGES = ['sl', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

const STORAGE_KEY = 'kd.lang'
const DEFAULT_LANGUAGE: Language = 'sl'

export function isLanguage(value: unknown): value is Language {
  return typeof value === 'string' && (LANGUAGES as readonly string[]).includes(value)
}

/** Reads the saved language; storage can be unavailable (private mode), so fall back quietly. */
export function getSavedLanguage(): Language {
  try {
    const saved = localStorage.getItem(STORAGE_KEY)
    return isLanguage(saved) ? saved : DEFAULT_LANGUAGE
  } catch {
    return DEFAULT_LANGUAGE
  }
}

export async function setLanguage(lang: Language): Promise<void> {
  try {
    localStorage.setItem(STORAGE_KEY, lang)
  } catch {
    // Not persisted; the choice still applies for this visit.
  }
  await i18n.changeLanguage(lang)
}

/** Locale used for numbers and dates (e.g. "12,40 €" in Slovenian). */
export function localeFor(lang: Language): string {
  return lang === 'sl' ? 'sl-SI' : 'en-GB'
}

export function initI18n(): typeof i18n {
  const lng = getSavedLanguage()
  void i18n.use(initReactI18next).init({
    resources: { sl: { translation: sl }, en: { translation: en } },
    lng,
    fallbackLng: DEFAULT_LANGUAGE,
    supportedLngs: [...LANGUAGES],
    interpolation: { escapeValue: false },
    returnNull: false,
  })
  document.documentElement.lang = lng
  i18n.on('languageChanged', (next) => {
    document.documentElement.lang = next
  })
  return i18n
}

export { i18n }
