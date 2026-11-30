import { useTranslation } from 'react-i18next'
import { setLanguage, type Language } from '../i18n'

/** Compact SL | EN switch with a sliding knob (design: Nastavitve → Jezik). */
export function LanguageSwitch() {
  const { t, i18n } = useTranslation()
  const current = (i18n.resolvedLanguage ?? 'sl') as Language
  const isEn = current === 'en'

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isEn}
      aria-label={t('settings.languageSwitch')}
      onClick={() => void setLanguage(isEn ? 'sl' : 'en')}
      className="press relative h-10 w-24 shrink-0 rounded-full bg-line shadow-[inset_0_1px_2px_rgb(0_0_0_/_0.08)] outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2"
    >
      <span
        aria-hidden="true"
        className={[
          'absolute top-1 h-8 w-11 rounded-full bg-brand shadow-[0_2px_6px_rgb(4_120_87_/_0.35)] transition-[left] duration-200 motion-reduce:transition-none',
          isEn ? 'left-12' : 'left-1',
        ].join(' ')}
      />
      <span
        aria-hidden="true"
        className={`absolute top-0 left-1 flex h-10 w-11 items-center justify-center text-sm font-extrabold transition-colors ${isEn ? 'text-ink-muted' : 'text-white'}`}
      >
        SL
      </span>
      <span
        aria-hidden="true"
        className={`absolute top-0 right-1 flex h-10 w-11 items-center justify-center text-sm font-extrabold transition-colors ${isEn ? 'text-white' : 'text-ink-muted'}`}
      >
        EN
      </span>
    </button>
  )
}
