import { useTranslation } from 'react-i18next'
import { Link } from 'react-router'
import type { Person, ReceiptSummary } from '../../shared/schemas'
import { useFormat } from '../lib/format'
import { genderOf, PERSON_CLASSES } from '../lib/people'

/** Two letters of the store, e.g. "Li" for Lidl, "Mü" for Müller. */
function storeBadge(store: string): string {
  const letters = [...store.replace(/[^\p{L}\p{N}]/gu, '')]
  return (letters[0]?.toUpperCase() ?? '?') + (letters[1]?.toLowerCase() ?? '')
}

/**
 * One receipt: store, date, who paid, the total, and a pill with what the
 * non-payer owes (coloured as that person), or "Poravnano" once settled.
 * The whole card opens Podrobnosti računa.
 */
export function ReceiptCard({
  receipt,
  me,
  partner,
}: {
  receipt: ReceiptSummary
  me: Person
  partner: Person | null
}) {
  const { t } = useTranslation()
  const { money, shortDate } = useFormat()
  const payer = receipt.payer === me.id ? me : partner
  const debtorId = receipt.payer === 'A' ? 'B' : 'A'
  const iOwe = debtorId === me.id
  const colors = PERSON_CLASSES[debtorId]
  const owed = money(receipt.owedCents)

  return (
    <Link
      to={`/receipts/${encodeURIComponent(receipt.id)}`}
      className="press flex items-center gap-3 rounded-[18px] bg-card p-3.5 text-ink no-underline shadow-[0_1px_2px_rgb(0_0_0_/_0.04)] outline-none focus-visible:ring-2 focus-visible:ring-ink"
    >
      <span
        aria-hidden="true"
        className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-base font-extrabold text-brand"
      >
        {storeBadge(receipt.store)}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-[3px]">
        <h3 className="m-0 truncate text-base font-semibold">{receipt.store}</h3>
        <span className="truncate text-[13px] text-ink-muted">
          {shortDate(receipt.date)} ·{' '}
          {t('receipts.paidBy', { context: genderOf(payer), name: payer?.name ?? '' })}
          {receipt.description && receipt.description !== receipt.store
            ? ` · ${receipt.description}`
            : ''}
        </span>
        {receipt.editedBy && (
          <span className="text-xs font-semibold text-ink-muted italic">
            {t('receipts.edited')}
          </span>
        )}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className="text-base font-bold">{money(receipt.totalCents)}</span>
        {receipt.status === 'settled' ? (
          <span className="rounded-full bg-brand-tint px-2 py-[3px] text-xs font-semibold text-brand">
            {t('receipts.settledPill')}
          </span>
        ) : (
          receipt.owedCents > 0 && (
            <span
              aria-label={
                iOwe
                  ? t('receipts.youOweLabel', { amount: owed })
                  : t('receipts.owesLabel', { name: partner?.name ?? '', amount: owed })
              }
              className={`rounded-full px-2 py-[3px] text-xs font-semibold ${colors.tint} ${colors.text}`}
            >
              {iOwe ? t('receipts.you') : (partner?.name ?? '')} {owed}
            </span>
          )
        )}
      </div>
    </Link>
  )
}
