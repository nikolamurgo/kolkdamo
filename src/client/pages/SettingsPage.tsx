import { Globe } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { PageHeader } from '../components/PageHeader'

export function SettingsPage() {
  const { t } = useTranslation()
  return (
    <>
      <PageHeader title={t('settings.title')} />
      <section className="rounded-[20px] bg-card px-4 py-1">
        <div className="flex min-h-16 items-center gap-3">
          <span className="flex size-[34px] shrink-0 items-center justify-center rounded-[10px] bg-brand-tint text-brand">
            <Globe size={20} aria-hidden="true" />
          </span>
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="text-base font-bold">{t('settings.language')}</span>
            <span className="text-sm text-ink-muted">{t('settings.languageName')}</span>
          </div>
          <LanguageSwitch />
        </div>
      </section>
      <p className="m-0 text-center text-[13px] text-ink-muted">
        {t('app.name')} · {t('settings.version')} {__APP_VERSION__}
      </p>
    </>
  )
}
