import { Skeleton } from '@heroui/react'
import { ReceiptEuro } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { BalanceInfo, ReceiptSummary } from '../../shared/schemas'
import { useAuth } from '../auth/context'
import { EmptyPage } from '../components/EmptyPage'
import { initialOf, PERSON_CLASSES } from '../lib/people'
import { useApiData } from '../lib/useApiData'
import { BalanceCard } from '../receipts/BalanceCard'
import { ReceiptCard } from '../receipts/ReceiptCard'

export function ReceiptsPage() {
  const { t } = useTranslation()
  const { user, partner } = useAuth()
  const balance = useApiData<BalanceInfo>('/balance')
  const open = useApiData<{ receipts: ReceiptSummary[] }>('/receipts?status=open')
  if (!user) return null

  const receipts = open.data?.receipts
  const failed = (balance.error && !balance.data) || (open.error && !open.data)
  const retry = () => {
    balance.reload()
    open.reload()
  }

  return (
    <>
      <header className="flex items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="text-sm text-ink-muted">
            {t('receipts.greeting', { name: user.name })}
          </span>
          <h1 className="m-0 text-[32px] leading-[1.1] font-extrabold tracking-tight">
            {t('receipts.title')}
          </h1>
        </div>
        <span
          aria-hidden="true"
          className={`flex size-10 shrink-0 items-center justify-center rounded-full text-base font-bold text-white ${PERSON_CLASSES[user.id].solid}`}
        >
          {initialOf(user.name)}
        </span>
      </header>

      {failed ? (
        <div
          role="alert"
          className="flex flex-col items-center gap-3 rounded-[20px] bg-card px-6 py-8 text-center"
        >
          <p className="m-0 text-[15px] text-ink-muted">{t('receipts.loadError')}</p>
          <button
            type="button"
            onClick={retry}
            className="press h-11 rounded-2xl bg-brand px-5 text-[15px] font-bold text-white"
          >
            {t('receipts.retry')}
          </button>
        </div>
      ) : (
        <>
          <BalanceCard balance={balance.data} me={user} partner={partner} />

          <div
            role="group"
            aria-label={t('receipts.tabsLabel')}
            className="grid grid-cols-2 gap-1 rounded-[14px] bg-line p-1"
          >
            <span
              aria-current="true"
              className="flex h-10 items-center justify-center rounded-[11px] bg-card text-sm font-semibold shadow-[0_1px_3px_rgb(0_0_0_/_0.08)]"
            >
              {t('receipts.tabOpen', { count: receipts?.length ?? 0 })}
            </span>
            <button
              type="button"
              disabled
              className="flex h-10 items-center justify-center gap-1.5 rounded-[11px] text-sm font-semibold text-ink-muted disabled:cursor-not-allowed"
            >
              {t('receipts.tabSettled')}
              <span className="rounded-full bg-card/70 px-1.5 py-px text-[11px] font-bold">
                {t('receipts.soon')}
              </span>
            </button>
          </div>

          {receipts === undefined ? (
            <div aria-busy="true" className="flex flex-col gap-2.5">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-[72px] rounded-[18px]" />
              ))}
            </div>
          ) : receipts.length === 0 ? (
            <EmptyPage
              icon={ReceiptEuro}
              title={t('receipts.emptyTitle')}
              body={t('receipts.emptyBody')}
            />
          ) : (
            <ul
              aria-label={t('receipts.openList')}
              className="m-0 flex list-none flex-col gap-2.5 p-0"
            >
              {receipts.map((receipt) => (
                <li key={receipt.id}>
                  <ReceiptCard receipt={receipt} me={user} partner={partner} />
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  )
}
