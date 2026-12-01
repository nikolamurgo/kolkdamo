import { Globe } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth/context'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { PageHeader } from '../components/PageHeader'

const AVATAR = { A: 'bg-person-a', B: 'bg-person-b' } as const

export function SettingsPage() {
  const { t } = useTranslation()
  const { user, logout } = useAuth()
  const [signingOut, setSigningOut] = useState(false)

  return (
    <>
      <PageHeader title={t('settings.title')} />
      {user && (
        <section className="flex items-center gap-3.5 rounded-[20px] bg-card p-4">
          <span
            aria-hidden="true"
            className={`flex size-[52px] shrink-0 items-center justify-center rounded-full text-[22px] font-extrabold text-white ${AVATAR[user.id]}`}
          >
            {user.name.charAt(0).toUpperCase()}
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="truncate text-[19px] font-bold">{user.name}</span>
            <span className="text-sm text-ink-muted">{t('settings.signedIn')}</span>
          </div>
        </section>
      )}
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
      <button
        type="button"
        disabled={signingOut}
        onClick={() => {
          setSigningOut(true)
          void logout()
        }}
        className="press h-[52px] rounded-2xl bg-card text-base font-bold text-[#be123c] outline-none focus-visible:ring-2 focus-visible:ring-brand disabled:opacity-60"
      >
        {t('settings.signOut')}
      </button>
      <p className="m-0 text-center text-[13px] text-ink-muted">
        {t('app.name')} · {t('settings.version')} {__APP_VERSION__}
      </p>
    </>
  )
}
