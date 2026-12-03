import { Skeleton } from '@heroui/react'
import { CheckCircle2, ReceiptEuro } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router'
import type { BalanceInfo, Person, ReceiptPage, ReceiptSummary } from '../../shared/schemas'
import { useAuth } from '../auth/context'
import { EmptyPage } from '../components/EmptyPage'
import { PageHeader } from '../components/PageHeader'
import { SegmentPill } from '../components/SegmentPill'
import { api } from '../lib/api'
import { initialOf, PERSON_CLASSES } from '../lib/people'
import { useApiData } from '../lib/useApiData'
import { BalanceCard } from '../receipts/BalanceCard'
import { ReceiptCard } from '../receipts/ReceiptCard'
import { SettleUpSheet } from '../receipts/SettleUpSheet'

export function ReceiptsPage() {
  const { t } = useTranslation()
  const { user, partner } = useAuth()
  const balance = useApiData<BalanceInfo>('/balance')
  const open = useApiData<{ receipts: ReceiptSummary[] }>('/receipts?status=open')
  // The tab lives in the URL, so coming back from a receipt keeps it.
  const [params, setParams] = useSearchParams()
  const tab = params.get('tab') === 'settled' ? 'settled' : 'open'
  const [settling, setSettling] = useState(false)
  // Bumped after a settle-up, so the Poravnani tab loads afresh.
  const [settledVersion, setSettledVersion] = useState(0)
  if (!user) return null

  const receipts = open.data?.receipts
  const failed = (balance.error && !balance.data) || (open.error && !open.data)
  const retry = () => {
    balance.reload()
    open.reload()
  }

  return (
    <>
      <PageHeader
        eyebrow={t('receipts.greeting', { name: user.name })}
        title={t('receipts.title')}
        action={
          <span
            aria-hidden="true"
            className={`flex size-10 shrink-0 items-center justify-center rounded-full text-base font-bold text-white ${PERSON_CLASSES[user.id].solid}`}
          >
            {initialOf(user.name)}
          </span>
        }
      />

      {failed ? (
        <div
          role="alert"
          className="appear flex flex-col items-center gap-3 rounded-[20px] bg-card px-6 py-8 text-center"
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
          <BalanceCard
            balance={balance.data}
            me={user}
            partner={partner}
            onSettleUp={() => setSettling(true)}
          />
          <SettleUpSheet
            open={settling}
            onOpenChange={setSettling}
            receipts={receipts ?? []}
            me={user}
            partner={partner}
            onSettled={() => {
              retry()
              setSettledVersion((v) => v + 1)
            }}
            onStale={retry}
          />

          <div
            role="group"
            aria-label={t('receipts.tabsLabel')}
            className="relative grid grid-cols-2 gap-1 rounded-[14px] bg-line p-1"
          >
            <SegmentPill
              count={2}
              index={tab === 'open' ? 0 : 1}
              className="bg-card shadow-[0_1px_3px_rgb(0_0_0_/_0.08)]"
            />
            {(['open', 'settled'] as const).map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={tab === name}
                onClick={() => setParams(name === 'open' ? {} : { tab: name }, { replace: true })}
                className={[
                  'relative flex h-10 items-center justify-center rounded-[11px] text-sm font-semibold transition-colors duration-300',
                  tab === name ? 'text-ink' : 'text-ink-muted',
                ].join(' ')}
              >
                {name === 'open'
                  ? t('receipts.tabOpen', { count: receipts?.length ?? 0 })
                  : t('receipts.tabSettled', { count: balance.data?.settledCount ?? 0 })}
              </button>
            ))}
          </div>

          {tab === 'settled' ? (
            <SettledList key={settledVersion} me={user} partner={partner} />
          ) : receipts === undefined ? (
            <CardSkeletons />
          ) : receipts.length === 0 ? (
            <EmptyPage
              icon={ReceiptEuro}
              title={t('receipts.emptyTitle')}
              body={t('receipts.emptyBody')}
            />
          ) : (
            <ReceiptList
              label={t('receipts.openList')}
              receipts={receipts}
              me={user}
              partner={partner}
            />
          )}
        </>
      )}
    </>
  )
}

function CardSkeletons() {
  return (
    <div aria-busy="true" className="flex flex-col gap-2.5">
      {[0, 1, 2].map((i) => (
        <Skeleton key={i} className="h-[72px] rounded-[18px]" />
      ))}
    </div>
  )
}

function ReceiptList({
  label,
  receipts,
  me,
  partner,
}: {
  label: string
  receipts: ReceiptSummary[]
  me: Person
  partner: Person | null
}) {
  return (
    <ul aria-label={label} className="appear m-0 flex list-none flex-col gap-2.5 p-0">
      {receipts.map((receipt) => (
        <li key={receipt.id}>
          <ReceiptCard receipt={receipt} me={me} partner={partner} />
        </li>
      ))}
    </ul>
  )
}

type MorePages = {
  receipts: ReceiptSummary[]
  /** Set once a later page was loaded; it then replaces the first page's cursor. */
  nextCursor: string | null | undefined
  loading: boolean
  failed: boolean
}

/** Poravnani: newest settlement first, one page at a time. */
function SettledList({ me, partner }: { me: Person; partner: Person | null }) {
  const { t } = useTranslation()
  const first = useApiData<ReceiptPage>('/receipts?status=settled')
  const [more, setMore] = useState<MorePages>({
    receipts: [],
    nextCursor: undefined,
    loading: false,
    failed: false,
  })

  const loadMore = (cursor: string) => {
    setMore((m) => ({ ...m, loading: true, failed: false }))
    api<ReceiptPage>(`/receipts?status=settled&cursor=${encodeURIComponent(cursor)}`).then(
      (page) =>
        setMore((m) => ({
          receipts: [...m.receipts, ...page.receipts],
          nextCursor: page.nextCursor,
          loading: false,
          failed: false,
        })),
      () => setMore((m) => ({ ...m, loading: false, failed: true })),
    )
  }

  if (!first.data) {
    return first.error ? (
      <div
        role="alert"
        className="appear flex flex-col items-center gap-3 rounded-[20px] bg-card px-6 py-8 text-center"
      >
        <p className="m-0 text-[15px] text-ink-muted">{t('receipts.loadError')}</p>
        <button
          type="button"
          onClick={first.reload}
          className="press h-11 rounded-2xl bg-brand px-5 text-[15px] font-bold text-white"
        >
          {t('receipts.retry')}
        </button>
      </div>
    ) : (
      <CardSkeletons />
    )
  }

  // A refreshed first page may now hold receipts that were on a later page.
  const firstIds = new Set(first.data.receipts.map((r) => r.id))
  const receipts = [...first.data.receipts, ...more.receipts.filter((r) => !firstIds.has(r.id))]
  const nextCursor = more.nextCursor === undefined ? first.data.nextCursor : more.nextCursor
  const { loading: loadingMore, failed } = more
  if (receipts.length === 0) {
    return (
      <EmptyPage
        icon={CheckCircle2}
        title={t('receipts.settledEmptyTitle')}
        body={t('receipts.settledEmptyBody')}
      />
    )
  }
  return (
    <>
      <ReceiptList
        label={t('receipts.settledList')}
        receipts={receipts}
        me={me}
        partner={partner}
      />
      {failed && (
        <p role="alert" className="appear m-0 text-center text-sm font-semibold text-due-text">
          {t('receipts.loadError')}
        </p>
      )}
      {nextCursor && (
        <button
          type="button"
          disabled={loadingMore}
          onClick={() => loadMore(nextCursor)}
          className="press h-[50px] rounded-2xl bg-card text-[15px] font-bold text-brand disabled:opacity-50"
        >
          {loadingMore ? t('receipts.loadingMore') : t('receipts.loadMore')}
        </button>
      )}
    </>
  )
}
