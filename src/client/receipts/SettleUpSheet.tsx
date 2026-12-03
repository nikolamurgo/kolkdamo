import { Drawer } from '@heroui/react'
import { ArrowDownLeft, Check } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { canConfirmSettlement, netSettlement } from '../../shared/money'
import type { Person, ReceiptSummary, SettleUpInput } from '../../shared/schemas'
import { api, ApiError } from '../lib/api'
import { useFormat } from '../lib/format'
import { dativeOf, genderOf } from '../lib/people'

/**
 * Poravnaj vse: every open receipt, all selected, and the net they come to.
 * Only the person who receives the net confirms ("Prejel sem X €"); at 0 € either may.
 * The server checks the same rules again and refuses if the receipts changed meanwhile.
 */
export function SettleUpSheet({
  open,
  onOpenChange,
  receipts,
  me,
  partner,
  onSettled,
  onStale,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  receipts: ReceiptSummary[]
  me: Person
  partner: Person | null
  /** After a settle-up: reload the balance and the lists. */
  onSettled: () => void
  /** The server said the receipts changed: reload them so the sheet shows the current ones. */
  onStale: () => void
}) {
  const { t } = useTranslation()
  const { money, shortDate } = useFormat()
  // Unticked receipts, so a receipt added meanwhile shows up ticked, like the rest.
  const [unticked, setUnticked] = useState<ReadonlySet<string>>(new Set())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const selected = receipts.filter((r) => !unticked.has(r.id))
  const net = netSettlement(selected)
  const iReceive = net.to === me.id
  const canConfirm = selected.length > 0 && canConfirmSettlement(net, me.id)
  const tone = net.to !== null && !iReceive ? 'pay' : 'get'

  const toggle = (id: string) => {
    setError(null)
    setUnticked((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const close = (next: boolean) => {
    if (busy) return
    if (!next) {
      setUnticked(new Set())
      setError(null)
    }
    onOpenChange(next)
  }

  const confirm = async () => {
    if (!canConfirm || busy) return
    setBusy(true)
    setError(null)
    const body: SettleUpInput = {
      receiptIds: selected.map((r) => r.id),
      expectedAmountCents: net.amountCents,
      expectedTo: net.to,
    }
    try {
      await api('/settlements', { method: 'POST', body })
      setBusy(false)
      setUnticked(new Set())
      onOpenChange(false)
      onSettled()
    } catch (e) {
      const code = e instanceof ApiError ? e.code : 'internal'
      const known = ['receipts_changed', 'forbidden', 'network'].includes(code)
      setError(t(`settle.errors.${known ? code : 'internal'}`))
      setBusy(false)
      if (code === 'receipts_changed') onStale()
    }
  }

  const verb =
    net.to === null ? t('settle.even') : iReceive ? t('settle.youGet') : t('settle.youPay')
  const sentence =
    net.to === null
      ? t('settle.nobodySends')
      : iReceive
        ? t('settle.sendsYou', { name: partner?.name ?? '' })
        : t('settle.youSend', { name: partner?.name ?? '', dative: dativeOf(partner) })
  const countText =
    selected.length === 0
      ? t('settle.none')
      : [
          t('settle.count', { count: selected.length }),
          selected.length > 1 ? t('settle.offset') : null,
        ]
          .filter(Boolean)
          .join(' · ')

  return (
    <Drawer isOpen={open} onOpenChange={close}>
      <Drawer.Backdrop isDismissable={!busy}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
            <Drawer.Handle />
            <Drawer.Header>
              <Drawer.Heading className="text-[22px] font-extrabold tracking-tight">
                {t('settle.title')}
              </Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="flex flex-col gap-4">
              <fieldset className="m-0 min-w-0 border-0 p-0">
                <legend className="sr-only">{t('settle.listLabel')}</legend>
                <ul className="m-0 flex max-h-[38dvh] list-none flex-col overflow-y-auto rounded-[18px] border border-line p-0">
                  {receipts.map((receipt) => (
                    <li key={receipt.id} className="border-b border-page last:border-b-0">
                      <ReceiptRow
                        receipt={receipt}
                        me={me}
                        checked={!unticked.has(receipt.id)}
                        disabled={busy}
                        onToggle={() => toggle(receipt.id)}
                        subline={`${shortDate(receipt.date)} · ${
                          receipt.owedCents === 0
                            ? t('settle.nobody')
                            : receipt.payer === me.id
                              ? t('settle.owesYou', { name: partner?.name ?? '' })
                              : t('settle.youOwe', {
                                  name: partner?.name ?? '',
                                  dative: dativeOf(partner),
                                })
                        }`}
                        amount={money(receipt.owedCents)}
                      />
                    </li>
                  ))}
                </ul>
              </fieldset>

              <div
                aria-live="polite"
                data-testid="settle-net"
                data-direction={tone}
                className={[
                  'balance-animated flex flex-col gap-1 rounded-[18px] p-4 text-white',
                  tone === 'pay' ? 'bg-due-dark' : 'bg-brand-dark',
                ].join(' ')}
              >
                <span className="flex items-center gap-2 text-lg font-extrabold">
                  <span
                    aria-hidden="true"
                    className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/15"
                  >
                    {net.to === null ? (
                      <Check size={18} strokeWidth={2.6} />
                    ) : (
                      <ArrowDownLeft
                        size={18}
                        strokeWidth={2.6}
                        className={`balance-arrow ${tone === 'pay' ? 'rotate-180' : ''}`}
                      />
                    )}
                  </span>
                  {verb}
                </span>
                <span
                  data-testid="settle-amount"
                  className="text-[34px] leading-[1.05] font-extrabold tracking-[-0.03em]"
                >
                  {money(net.amountCents)}
                </span>
                <span
                  className={`balance-fade text-sm font-semibold ${tone === 'pay' ? 'text-[#fee2e2]' : 'text-[#d1fae5]'}`}
                >
                  {sentence}
                </span>
                <span
                  className={`balance-fade text-xs ${tone === 'pay' ? 'text-[#fecaca]' : 'text-[#a7f3d0]'}`}
                >
                  {countText}
                </span>
              </div>

              {error && (
                <p
                  role="alert"
                  className="appear m-0 text-center text-sm font-semibold text-due-text"
                >
                  {error}
                </p>
              )}

              {selected.length > 0 && !canConfirm ? (
                <p className="m-0 flex min-h-[54px] items-center justify-center rounded-2xl bg-page px-3 text-center text-sm font-semibold text-ink-muted">
                  {t('settle.wait', { name: partner?.name ?? '' })}
                </p>
              ) : (
                <button
                  type="button"
                  disabled={!canConfirm || busy}
                  onClick={() => void confirm()}
                  className="press h-[54px] w-full rounded-2xl bg-brand text-[17px] font-bold text-white disabled:opacity-50"
                >
                  {busy
                    ? t('settle.saving')
                    : net.to === null
                      ? t('settle.confirmEven')
                      : t('settle.confirm', {
                          context: genderOf(me),
                          amount: money(net.amountCents),
                        })}
                </button>
              )}
            </Drawer.Body>
            <Drawer.Footer>
              <button
                type="button"
                disabled={busy}
                onClick={() => close(false)}
                className="press h-[50px] w-full rounded-2xl text-base font-bold text-brand disabled:opacity-50"
              >
                {t('settle.cancel')}
              </button>
            </Drawer.Footer>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  )
}

/** One receipt with a real checkbox; the amount is + when it is owed to me, − when I owe. */
function ReceiptRow({
  receipt,
  me,
  checked,
  disabled,
  onToggle,
  subline,
  amount,
}: {
  receipt: ReceiptSummary
  me: Person
  checked: boolean
  disabled: boolean
  onToggle: () => void
  subline: string
  amount: string
}) {
  const sign = receipt.owedCents === 0 ? '' : receipt.payer === me.id ? '+' : '−'
  const color =
    receipt.owedCents === 0
      ? 'text-ink-muted'
      : receipt.payer === me.id
        ? 'text-brand'
        : 'text-due-text'
  return (
    <label className="relative flex cursor-pointer items-center gap-3 bg-card p-3.5 transition-colors duration-200 active:bg-page has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink has-[:focus-visible]:ring-inset">
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={onToggle}
        className="absolute size-px opacity-0"
      />
      <span
        aria-hidden="true"
        className={[
          'flex size-6 shrink-0 items-center justify-center rounded-[7px] border-2 text-white transition-colors duration-200',
          checked ? 'border-brand bg-brand' : 'border-[#a1a1aa] bg-card',
        ].join(' ')}
      >
        {checked && <Check size={14} strokeWidth={3.2} />}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-semibold">{receipt.store}</span>
        <span className="truncate text-xs text-ink-muted">{subline}</span>
      </span>
      <span className={`shrink-0 text-[15px] font-bold ${color}`}>
        {sign}
        {amount}
      </span>
    </label>
  )
}
