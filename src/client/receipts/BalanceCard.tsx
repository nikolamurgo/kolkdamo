import { Skeleton } from '@heroui/react'
import { ArrowDownLeft, ArrowLeftRight, Check } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import type { BalanceInfo, Person } from '../../shared/schemas'
import { useFormat } from '../lib/format'
import { dativeOf, genderOf } from '../lib/people'

/** Colours per direction: green when money comes to me, red when I pay. */
const TONES = {
  owed_to_me: {
    card: 'bg-brand-dark shadow-[0_10px_30px_rgb(6_95_70_/_0.25)]',
    soft: 'text-[#d1fae5]',
    label: 'text-[#a7f3d0]',
    button: 'text-brand-dark',
  },
  i_owe: {
    card: 'bg-due-dark shadow-[0_10px_30px_rgb(153_27_27_/_0.25)]',
    soft: 'text-[#fee2e2]',
    label: 'text-[#fecaca]',
    button: 'text-due-dark',
  },
} as const

/**
 * The card on the home screen: who owes whom across all open receipts. The
 * direction reads at a glance three ways at once, so it never rests on colour
 * alone: the card colour, a big verb ("Dobiš" / "Plačaš") and an arrow (money
 * coming in or going out). The full sentence stays underneath.
 */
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
  const direction = balance?.direction ?? 'even'
  const tone = direction === 'i_owe' ? TONES.i_owe : TONES.owed_to_me

  const verb =
    direction === 'owed_to_me'
      ? t('balance.youGet')
      : direction === 'i_owe'
        ? t('balance.youPay')
        : t('balance.even')
  const sentence =
    direction === 'owed_to_me'
      ? t('balance.owedToMe', { name: partnerName })
      : direction === 'i_owe'
        ? t('balance.iOwe', { name: partnerName, dative: dativeOf(partner) })
        : null
  // Animate only when the direction changes on screen, not when the first data arrives.
  const [shown, setShown] = useState(balance?.direction)
  const [animated, setAnimated] = useState(false)
  if (balance && balance.direction !== shown) {
    setShown(balance.direction)
    if (shown !== undefined) setAnimated(true)
  }
  const label = balance
    ? [verb, money(balance.amountCents), sentence].filter(Boolean).join(' · ')
    : undefined

  return (
    <section
      aria-label={label}
      aria-busy={!balance}
      data-direction={balance?.direction}
      className={`flex flex-col gap-3.5 rounded-[24px] p-5 text-white ${tone.card} ${animated ? 'balance-animated' : ''}`}
    >
      <div className="flex flex-col gap-1.5">
        {balance ? (
          <>
            <span className="flex items-center gap-2 text-[22px] leading-tight font-extrabold tracking-tight">
              <span
                aria-hidden="true"
                className="flex size-8 shrink-0 items-center justify-center rounded-full bg-white/15"
              >
                {direction === 'even' ? (
                  <Check size={20} strokeWidth={2.6} />
                ) : (
                  // One arrow that turns round: in (down-left) when I get money, out when I pay.
                  <ArrowDownLeft
                    size={20}
                    strokeWidth={2.6}
                    className={`balance-arrow ${direction === 'i_owe' ? 'rotate-180' : ''}`}
                  />
                )}
              </span>
              <span key={direction} data-testid="balance-verb" className="balance-swap">
                {verb}
              </span>
            </span>
            <span
              key={direction}
              data-testid="balance-amount"
              className="balance-swap text-[44px] leading-none font-extrabold tracking-[-0.03em]"
            >
              {money(balance.amountCents)}
            </span>
            {sentence && (
              <span className={`balance-fade text-[15px] font-semibold ${tone.soft}`}>
                {sentence}
              </span>
            )}
          </>
        ) : (
          <>
            <Skeleton className="h-7 w-32 rounded-md bg-white/15" />
            <Skeleton className="h-11 w-44 rounded-lg bg-white/15" />
          </>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat
          label={t('balance.paidByMe', { context: genderOf(me) })}
          labelClass={tone.label}
          value={balance && money(balance.paidByMeCents)}
        />
        <Stat
          label={t('balance.paidByOther', { context: genderOf(partner), name: partnerName })}
          labelClass={tone.label}
          value={balance && money(balance.paidByOtherCents)}
        />
      </div>
      <button
        type="button"
        disabled
        className={`flex h-12 items-center justify-center gap-2 rounded-[14px] bg-white text-base font-bold disabled:cursor-not-allowed disabled:opacity-70 balance-fade ${tone.button}`}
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

function Stat({
  label,
  labelClass,
  value,
}: {
  label: string
  labelClass: string
  value: string | undefined
}) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 rounded-[14px] bg-white/10 px-3 py-2.5">
      <span className={`balance-fade truncate text-xs ${labelClass}`}>{label}</span>
      {value === undefined ? (
        <Skeleton className="h-5 w-16 rounded-md bg-white/15" />
      ) : (
        <span className="text-base font-bold">{value}</span>
      )}
    </div>
  )
}
