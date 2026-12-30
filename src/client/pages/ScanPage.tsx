import { Check, CircleAlert, X } from 'lucide-react'
import { useEffect, useRef, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useNavigate, useSearchParams } from 'react-router'
import { useBack } from '../lib/useBack'
import { navigateWithDirection } from '../navigation'
import { useScan, type ScanProblem } from '../scan/context'
import { PhotoPicker, type PhotoPickerHandle } from '../scan/PhotoPicker'

type Step = 'done' | 'active' | 'waiting' | 'failed'
type Action = 'manual' | 'retry' | 'again'

/** What to offer first: whatever is most likely to help with this problem. */
const FIRST_ACTION: Record<ScanProblem, Action> = {
  read: 'again',
  too_large: 'again',
  network: 'retry',
  upload: 'retry',
  unavailable: 'manual',
  unreadable: 'manual',
}

/** Branje računa: the photo with the progress of reading it, or what to do when it fails. */
export function ScanPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const listId = params.get('list')
  const { scan, start, retry } = useScan()
  const picker = useRef<PhotoPickerHandle>(null)
  const back = useBack(listId ? `/lists/${encodeURIComponent(listId)}` : '/')
  const query = listId ? `?list=${encodeURIComponent(listId)}` : ''

  const ready = scan?.state === 'ready'
  useEffect(() => {
    // Replaced, so "back" from the review leads out and not to this screen again.
    if (ready) {
      navigateWithDirection(navigate, `/receipts/new/review${query}`, 'forward', { replace: true })
    }
  }, [ready, navigate, query])

  // Opened without a photo, for example after a reload.
  if (!scan) return <Navigate to="/" replace />

  const problem = scan.state === 'failed' ? scan.problem : null
  const uploaded = scan.photoKey !== null
  const readStep: Step = ready ? 'done' : uploaded ? (problem ? 'failed' : 'active') : 'waiting'

  const actions: Record<Action, { label: string; run: () => void }> = {
    manual: {
      label: t('scan.manual'),
      run: () => {
        // The photo comes along, unless it can't be used as one.
        const usable = problem !== 'read' && problem !== 'too_large'
        const to = new URLSearchParams({
          ...(listId && { list: listId }),
          ...(usable && { photo: 'scan' }),
        })
        const search = to.size > 0 ? `?${to}` : ''
        navigateWithDirection(navigate, `/receipts/new/manual${search}`, 'forward', {
          replace: true,
        })
      },
    },
    retry: { label: t('scan.retry'), run: retry },
    again: {
      label: t(scan.source === 'camera' ? 'scan.photoAgain' : 'scan.pickAgain'),
      run: () => picker.current?.open(scan.source),
    },
  }
  const first = problem && FIRST_ACTION[problem]
  // Trying again can't help with a file that isn't a photo.
  const canRetry = problem !== null && FIRST_ACTION[problem] !== 'again'
  const others = (['retry', 'again', 'manual'] as const).filter(
    (action) => action !== first && (action !== 'retry' || canRetry),
  )

  return (
    <div className="flex h-dvh flex-col bg-ink">
      <PhotoPicker ref={picker} onPick={start} />
      <header className="pt-safe px-safe grid grid-cols-[44px_1fr_44px] items-center gap-2 pb-3 text-white">
        <button
          type="button"
          aria-label={t('scan.close')}
          onClick={back}
          className="press flex size-11 items-center justify-center rounded-full bg-white/12"
        >
          <X size={22} aria-hidden="true" />
        </button>
        <h1 className="m-0 truncate text-center text-[17px] font-bold">{t('scan.title')}</h1>
      </header>

      <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden px-6 pt-1 pb-5">
        {scan.url && (
          <div className="appear relative flex max-h-full overflow-hidden rounded-md shadow-[0_20px_40px_rgb(0_0_0_/_0.45)]">
            <img src={scan.url} alt={t('scan.photo')} className="max-h-full object-contain" />
            {scan.state === 'reading' && <span aria-hidden="true" className="scan-line" />}
          </div>
        )}
      </div>

      <section className="px-safe rounded-t-[28px] bg-card pt-[22px] pb-[calc(env(safe-area-inset-bottom,0px)+16px)]">
        <div className="mx-auto flex w-full max-w-[480px] flex-col gap-[18px] px-1">
          <div role={problem ? 'alert' : 'status'} className="flex flex-col gap-1">
            <h2 className="m-0 text-[22px] font-extrabold tracking-tight">
              {t(problem ? 'scan.failed' : 'scan.reading')}
            </h2>
            <p className="m-0 text-sm text-ink-muted">
              {t(problem ? `scan.problems.${problem}` : 'scan.hint')}
            </p>
          </div>
          <ul className="m-0 flex list-none flex-col gap-3 p-0 text-[15px]">
            <StepRow step={uploaded ? 'done' : problem ? 'failed' : 'active'}>
              {t(uploaded ? 'scan.uploaded' : 'scan.uploading')}
            </StepRow>
            <StepRow step={readStep}>{t('scan.recognising')}</StepRow>
            <StepRow step={ready ? 'done' : 'waiting'}>{t('scan.checking')}</StepRow>
          </ul>
          {first && (
            <button
              type="button"
              onClick={actions[first].run}
              className="press appear h-[54px] w-full rounded-2xl bg-brand text-[17px] font-bold text-white"
            >
              {actions[first].label}
            </button>
          )}
          <div className="flex flex-wrap justify-center gap-x-6">
            {others.map((action) => (
              <button
                key={action}
                type="button"
                onClick={actions[action].run}
                className="press min-h-11 text-sm font-semibold text-brand"
              >
                {actions[action].label}
              </button>
            ))}
          </div>
        </div>
      </section>
    </div>
  )
}

function StepRow({ step, children }: { step: Step; children: ReactNode }) {
  return (
    <li
      data-step={step}
      className={[
        'flex items-center gap-3',
        step === 'active' ? 'font-semibold' : step === 'waiting' ? 'text-ink-muted' : '',
      ].join(' ')}
    >
      {step === 'done' ? (
        <span className="appear flex size-[26px] shrink-0 items-center justify-center rounded-full bg-brand text-white">
          <Check size={16} strokeWidth={3} aria-hidden="true" />
        </span>
      ) : step === 'failed' ? (
        <CircleAlert size={26} className="shrink-0 text-due-text" aria-hidden="true" />
      ) : (
        <span
          aria-hidden="true"
          className={[
            'size-[26px] shrink-0 rounded-full',
            step === 'active'
              ? 'animate-spin border-[3px] border-[#a7f3d0] border-t-brand'
              : 'border-2 border-[#d4d4d8]',
          ].join(' ')}
        />
      )}
      {children}
    </li>
  )
}
