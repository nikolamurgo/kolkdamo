import { Chip } from '@heroui/react'
import { Eye, EyeOff, ScanFace } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth/context'
import { LanguageSwitch } from '../components/LanguageSwitch'
import { LogoSymbol } from '../components/Logo'
import { ApiError } from '../lib/api'

const BRAND_DARK = '#065f46'

const inputClass =
  'h-[52px] w-full rounded-2xl border-[1.5px] border-[#d4d4d8] bg-[#fafafa] px-4 text-[17px] font-semibold text-ink outline-none placeholder:font-medium placeholder:text-ink-muted/70 focus:border-brand focus:bg-white focus:ring-2 focus:ring-brand/20'

/** Prijava: email + password. Face ID joins in a later version. */
export function LoginPage() {
  const { t } = useTranslation()
  const { login } = useAuth()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  useThemeColor(BRAND_DARK)

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting) return
    setError(null)
    setSubmitting(true)
    try {
      await login({ email, password })
    } catch (err) {
      const code = err instanceof ApiError ? err.code : 'internal'
      setError(t(`login.errors.${code}`, { defaultValue: t('login.errors.internal') }))
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col bg-brand-dark text-ink">
      <div className="pt-safe px-safe relative mx-auto flex w-full max-w-[480px] flex-1 flex-col justify-end gap-4 pb-[26px]">
        <div className="absolute top-[calc(env(safe-area-inset-top)+12px)] right-[max(24px,env(safe-area-inset-right))]">
          <LanguageSwitch tone="brand" />
        </div>
        <div className="flex flex-col gap-4 px-2 pt-24">
          <LogoSymbol size={104} />
          <div className="flex flex-col gap-1.5">
            <span className="text-[50px] leading-none font-extrabold tracking-[-0.045em] text-white">
              {t('app.name')}
            </span>
            <span className="text-[17px] font-medium text-[#d1fae5]">{t('login.tagline')}</span>
          </div>
        </div>
      </div>

      <form
        onSubmit={onSubmit}
        noValidate
        className="mx-auto flex w-full max-w-[480px] flex-col gap-3.5 rounded-t-[32px] bg-white px-5 pt-[26px] pb-[calc(env(safe-area-inset-bottom)+28px)]"
      >
        <h1 className="m-0 text-[26px] font-extrabold tracking-[-0.02em]">{t('login.title')}</h1>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="email" className="text-sm font-bold text-shared">
            {t('login.email')}
          </label>
          <input
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            placeholder={t('login.emailPlaceholder')}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'login-error' : undefined}
            className={inputClass}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="password" className="text-sm font-bold text-shared">
            {t('login.password')}
          </label>
          <div className="relative">
            <input
              id="password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              required
              placeholder={t('login.passwordPlaceholder')}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'login-error' : undefined}
              className={`${inputClass} pr-[52px]`}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? t('login.hidePassword') : t('login.showPassword')}
              aria-pressed={showPassword}
              className="absolute top-1 right-1 flex size-11 items-center justify-center rounded-xl text-ink-muted outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              {showPassword ? (
                <EyeOff size={22} aria-hidden="true" />
              ) : (
                <Eye size={22} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {error && (
          <p
            id="login-error"
            role="alert"
            className="m-0 rounded-xl bg-due-tint px-3.5 py-2.5 text-[15px] font-semibold text-due-text"
          >
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting || !email || !password}
          className="press flex h-[54px] items-center justify-center rounded-2xl bg-brand text-[17px] font-bold text-white outline-none focus-visible:ring-2 focus-visible:ring-ink focus-visible:ring-offset-2 disabled:opacity-60"
        >
          {submitting ? t('login.submitting') : t('login.submit')}
        </button>

        <div className="flex items-center gap-3 text-sm font-semibold text-ink-muted">
          <span className="h-px flex-1 bg-line" />
          {t('login.or')}
          <span className="h-px flex-1 bg-line" />
        </div>

        <button
          type="button"
          disabled
          className="flex h-[54px] items-center justify-center gap-2.5 rounded-2xl border-[1.5px] border-[#d4d4d8] bg-white text-[17px] font-bold text-ink disabled:text-ink-muted"
        >
          <ScanFace size={24} className="text-brand opacity-60" aria-hidden="true" />
          {t('login.faceId')}
          <Chip size="sm" variant="soft">
            {t('add.soon')}
          </Chip>
        </button>
      </form>
    </div>
  )
}

/** Colours the browser chrome / status bar area to match the green login screen. */
function useThemeColor(color: string) {
  useEffect(() => {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) return
    const previous = meta.content
    meta.content = color
    return () => {
      meta.content = previous
    }
  }, [color])
}
