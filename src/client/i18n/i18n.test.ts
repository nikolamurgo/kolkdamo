import { describe, expect, it } from 'vitest'
import { getSavedLanguage, initI18n, isLanguage, localeFor, setLanguage } from '.'

describe('language preference', () => {
  it('defaults to Slovenian when nothing is saved', () => {
    expect(getSavedLanguage()).toBe('sl')
  })

  it('ignores an unknown saved value', () => {
    localStorage.setItem('kd.lang', 'de')
    expect(getSavedLanguage()).toBe('sl')
  })

  it('saves the choice and switches the UI language and <html lang>', async () => {
    const i18n = initI18n()
    await setLanguage('en')
    expect(localStorage.getItem('kd.lang')).toBe('en')
    expect(i18n.language).toBe('en')
    expect(document.documentElement.lang).toBe('en')
    expect(i18n.t('nav.receipts')).toBe('Receipts')
    await setLanguage('sl')
    expect(i18n.t('nav.receipts')).toBe('Računi')
  })

  it('recognises only supported languages', () => {
    expect(isLanguage('sl')).toBe(true)
    expect(isLanguage('en')).toBe(true)
    expect(isLanguage('hr')).toBe(false)
    expect(isLanguage(undefined)).toBe(false)
  })

  it('formats money the Slovenian way', () => {
    const eur = (lang: 'sl' | 'en') =>
      new Intl.NumberFormat(localeFor(lang), { style: 'currency', currency: 'EUR' }).format(12.4)
    // Intl separates amount and symbol with a non-breaking space, so "€" never wraps alone.
    expect(eur('sl')).toBe('12,40 €')
    expect(eur('en')).toBe('€12.40')
  })
})
