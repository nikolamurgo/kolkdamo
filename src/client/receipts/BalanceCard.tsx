import { Skeleton } from '@heroui/react'
import { ArrowLeftRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { BalanceInfo, Person } from '../../shared/schemas'
import { useFormat } from '../lib/format'
import { dativeOf, genderOf } from '../lib/people'

/** The green card on the home screen: who owes whom across all open receipts. */
export function BalanceCard({
  balance,
  me,
  partner,
}: {
  balance: BalanceInfo | undefined
  me: Person
  partner: Person | null
}) {
  const { t } = useTranslation()
  const { money } = useFormat()
  const partnerName = partner?.name ?? ''

  const title = !balance
    ? null
    : balance.direction === 'owed_to_me'
      ? t('balance.owedToMe', { name: partnerName })
      : balance.direction === 'i_owe'
        ? t('balance.iOwe', { name: partner?.name ?? '', dative: dativeOf(partner) })
        : t('balance.even')

  return (
    <section
      aria-label={title ?? undefined}
      aria-busy={!balance}
      className="flex flex-col gap-3.5 rounded-[24px] bg-brand-dark p-5 text-white shadow-[0_10px_30px_rgb(6_95_70_/_0.25)]"
    >
      <div className="flex flex-col gap-1">
        {balance ? (
          <>
            <span className="text-base font-semibold text-[#d1fae5]">{title}</span>
            <span
              data-testid="balance-amount"
              className="text-[44px] leading-none font-extrabold tracking-[-0.03em]"
            >
              {money(balance.amountCents)}
            </span>
          </>
        ) : (
          <>
            <Skeleton className="h-5 w-32 rounded-md bg-white/15" />
            <Skeleton className="h-11 w-44 rounded-lg bg-white/15" />
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat
          label={t('balance.paidByMe', { context: genderOf(me) })}
          value={balance && money(balance.paidByMeCents)}
        />
        <Stat
          label={t('balance.paidByOther', { context: genderOf(partner), name: partnerName })}
          value={balance && money(balance.paidByOtherCents)}
        />
      </div>
      <button
        type="button"
        disabled
        className="flex h-12 items-center justify-center gap-2 rounded-[14px] bg-white text-base font-bold text-brand-dark disabled:cursor-not-allowed disabled:opacity-70"
      >
        <ArrowLeftRight size={20} strokeWidth={2.2} aria-hidden="true" />
        <span>{t('balance.settleAll', { count: balance?.openCount ?? 0 })}</span>
        <span className="rounded-full bg-brand-tint px-2 py-0.5 text-xs font-bold text-brand">
          {t('receipts.soon')}
        </span>
      </button>
    </section>
  )
}

function Stat({ label, value }: { label: string; value: string | undefined }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[14px] bg-white/10 px-3 py-2.5">
      <span className="truncate text-xs text-[#a7f3d0]">{label}</span>
      {value === undefined ? (
        <Skeleton className="h-5 w-16 rounded-md bg-white/15" />
      ) : (
        <span className="text-base font-bold">{value}</span>
      )}
    </div>
  )
}
