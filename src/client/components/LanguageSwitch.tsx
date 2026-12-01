import { useTranslation } from 'react-i18next'
import { setLanguage, type Language } from '../i18n'

const TONES = {
  // Nastavitve: grey track, green knob.
  light: {
    track: 'h-10 w-24 bg-line shadow-[inset_0_1px_2px_rgb(0_0_0_/_0.08)] focus-visible:ring-brand',
    knob: 'top-1 h-8 w-11 bg-brand shadow-[0_2px_6px_rgb(4_120_87_/_0.35)]',
    label: 'h-10 w-11 text-sm',
    on: 'text-white',
    off: 'text-ink-muted',
    knobLeft: ['left-1', 'left-12'],
  },
  // Prijava: translucent track on the green background, white knob.
  brand: {
    track: 'h-[38px] w-[92px] bg-white/12 focus-visible:ring-white',
    knob: 'top-[3px] h-8 w-[42px] bg-white',
    label: 'h-[38px] w-[42px] text-[13px]',
    on: 'text-brand-dark',
    off: 'text-[#d1fae5]',
    knobLeft: ['left-[3px]', 'left-[47px]'],
  },
} as const

/** Compact SL | EN switch with a sliding knob (design: Nastavitve → Jezik, Prijava). */
export function LanguageSwitch({ tone = 'light' }: { tone?: keyof typeof TONES }) {
  const { t, i18n } = useTranslation()
  const current = (i18n.resolvedLanguage ?? 'sl') as Language
  const isEn = current === 'en'
  const s = TONES[tone]

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isEn}
      aria-label={t('settings.languageSwitch')}
      onClick={() => void setLanguage(isEn ? 'sl' : 'en')}
      className={`press relative shrink-0 rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${s.track}`}
    >
      <span
        aria-hidden="true"
        className={`absolute rounded-full transition-[left] duration-200 motion-reduce:transition-none ${s.knob} ${s.knobLeft[isEn ? 1 : 0]}`}
      />
      <span
        aria-hidden="true"
        className={`absolute top-0 left-1 flex items-center justify-center font-extrabold transition-colors ${s.label} ${isEn ? s.off : s.on}`}
      >
        SL
      </span>
      <span
        aria-hidden="true"
        className={`absolute top-0 right-1 flex items-center justify-center font-extrabold transition-colors ${s.label} ${isEn ? s.on : s.off}`}
      >
        EN
      </span>
    </button>
  )
}
