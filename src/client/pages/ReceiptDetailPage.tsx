import { Skeleton } from '@heroui/react'
import {
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  PencilLine,
  Trash2,
} from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { half, otherUser, type Owner } from '../../shared/money'
import type { Person, ReceiptDetail, ReceiptItem } from '../../shared/schemas'
import { useAuth } from '../auth/context'
import { api, ApiError } from '../lib/api'
import { dayOf, useFormat } from '../lib/format'
import { dativeOf, genderOf, initialOf, PERSON_CLASSES } from '../lib/people'
import { receiptPhotoUrl } from '../lib/photo'
import { useApiData } from '../lib/useApiData'
import { useBack } from '../lib/useBack'
import { navigateWithDirection, setNavDirection } from '../navigation'
import { ConfirmSheet } from '../receipts/ConfirmSheet'
import { Message } from '../components/Message'
import { PhotoViewer } from '../components/PhotoViewer'

type Sheet = 'settle' | 'delete' | null

/** Podrobnosti računa: the split, the items, and settling or deleting it. */
export function ReceiptDetailPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { id = '' } = useParams()
  const { user, partner } = useAuth()
  const detail = useApiData<{ receipt: ReceiptDetail }>(`/receipts/${encodeURIComponent(id)}`)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const back = useBack()

  if (!user) return null
  const receipt = detail.data?.receipt
  const notFound = detail.error?.status === 404

  const openSheet = (next: Sheet) => {
    setActionError(null)
    setSheet(next)
  }

  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    setActionError(null)
    try {
      await action()
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'internal'
      const known = ['receipt_settled', 'forbidden', 'not_found', 'network'].includes(code)
      setActionError(t(`detail.errors.${known ? code : 'internal'}`))
      // Someone else may have changed it meanwhile: show the current state behind the sheet.
      detail.reload()
    } finally {
      setBusy(false)
    }
  }

  const settle = () =>
    run(async () => {
      await api(`/receipts/${encodeURIComponent(id)}/settle`, { method: 'POST' })
      setSheet(null)
      detail.reload()
    })

  const remove = () =>
    run(async () => {
      await api(`/receipts/${encodeURIComponent(id)}`, { method: 'DELETE' })
      setSheet(null)
      navigateWithDirection(navigate, '/', 'back', { replace: true })
    })

  const canEdit = receipt?.status === 'open' && receipt.source === 'manual'

  return (
    <div className="min-h-dvh bg-page">
      <div className="pt-safe px-safe mx-auto flex w-full max-w-[480px] flex-col gap-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+24px)]">
        <header className="grid grid-cols-[44px_1fr_44px] items-center gap-2">
          <button
            type="button"
            aria-label={t('detail.back')}
            onClick={back}
            className="press flex size-11 items-center justify-center rounded-full bg-card text-ink"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <h1 className="m-0 truncate text-center text-[17px] font-bold">{t('detail.title')}</h1>
          {canEdit && (
            <button
              type="button"
              aria-label={t('detail.edit')}
              onClick={() =>
                navigateWithDirection(
                  navigate,
                  `/receipts/${encodeURIComponent(id)}/edit`,
                  'forward',
                )
              }
              className="press flex size-11 items-center justify-center rounded-full bg-card text-ink"
            >
              <PencilLine size={20} aria-hidden="true" />
            </button>
          )}
        </header>

        {notFound ? (
          <Message title={t('detail.notFoundTitle')} body={t('detail.notFoundBody')}>
            <button
              type="button"
              onClick={() => navigateWithDirection(navigate, '/', 'back', { replace: true })}
              className="press h-11 rounded-2xl bg-brand px-5 text-[15px] font-bold text-white"
            >
              {t('detail.home')}
            </button>
          </Message>
        ) : detail.error && !receipt ? (
          <Message body={t('detail.loadError')}>
            <button
              type="button"
              onClick={detail.reload}
              className="press h-11 rounded-2xl bg-brand px-5 text-[15px] font-bold text-white"
            >
              {t('receipts.retry')}
            </button>
          </Message>
        ) : !receipt ? (
          <div aria-busy="true" className="flex flex-col gap-3.5">
            <Skeleton className="h-[150px] rounded-[20px]" />
            <Skeleton className="h-[120px] rounded-[20px]" />
            <Skeleton className="h-[54px] rounded-2xl" />
          </div>
        ) : (
          <div className="appear flex flex-col gap-3.5">
            <ReceiptView
              receipt={receipt}
              me={user}
              partner={partner}
              onSettle={() => openSheet('settle')}
              onDelete={() => openSheet('delete')}
            />
          </div>
        )}
      </div>

      {receipt && (
        <>
          <SettleSheet
            receipt={receipt}
            me={user}
            partner={partner}
            open={sheet === 'settle'}
            onOpenChange={(open) => setSheet(open ? 'settle' : null)}
            onConfirm={() => void settle()}
            busy={busy}
            error={actionError}
          />
          <DeleteSheet
            receipt={receipt}
            open={sheet === 'delete'}
            onOpenChange={(open) => setSheet(open ? 'delete' : null)}
            onConfirm={() => void remove()}
            busy={busy}
            error={actionError}
          />
        </>
      )}
    </div>
  )
}

function ReceiptView({
  receipt,
  me,
  partner,
  onSettle,
  onDelete,
}: {
  receipt: ReceiptDetail
  me: Person
  partner: Person | null
  onSettle: () => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const { money, weekdayDate, longDate } = useFormat()
  const person = (userId: string) => (userId === me.id ? me : partner)
  const payer = person(receipt.payer)
  const debtor = person(otherUser(receipt.payer))
  const iPaid = receipt.payer === me.id
  const open = receipt.status === 'open'
  const editor = receipt.editedBy ? person(receipt.editedBy) : null

  // Once settled, the debt is told in the past: "Bor ti je plačal", "Plačala si Boru".
  const owedLabel =
    receipt.owedCents === 0
      ? t('manual.nobodyOwes')
      : open
        ? iPaid
          ? t('manual.owedToMe', { name: partner?.name ?? '' })
          : t('manual.iOwe', { name: partner?.name ?? '', dative: dativeOf(partner) })
        : iPaid
          ? t('detail.paidToMe', { context: genderOf(partner), name: partner?.name ?? '' })
          : t('detail.iPaid', {
              context: genderOf(me),
              name: partner?.name ?? '',
              dative: dativeOf(partner),
            })

  return (
    <>
      <section className="flex flex-col gap-3 rounded-[20px] bg-card p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="m-0 truncate text-[24px] leading-tight font-extrabold tracking-tight">
              {receipt.store}
            </h2>
            <span className="text-[13px] text-ink-muted">
              {weekdayDate(receipt.date)} ·{' '}
              {t('receipts.paidBy', { context: genderOf(payer), name: payer?.name ?? '' })}
            </span>
            {receipt.description && receipt.description !== receipt.store && (
              <span className="text-[15px] text-ink">{receipt.description}</span>
            )}
            {receipt.listId && receipt.listTitle && (
              <Link
                data-testid="from-list"
                to={`/lists/${encodeURIComponent(receipt.listId)}`}
                onClick={() => setNavDirection('forward')}
                className="press flex min-w-0 items-center gap-1.5 self-start text-[13px] font-semibold text-brand no-underline"
              >
                <ListChecks size={15} className="shrink-0" aria-hidden="true" />
                <span className="truncate">
                  {t('detail.fromList', { title: receipt.listTitle })}
                </span>
              </Link>
            )}
          </div>
          <span
            className={[
              'shrink-0 rounded-full px-2.5 py-1 text-xs font-bold',
              open ? 'bg-due-tint text-due-text' : 'bg-brand-tint text-brand',
            ].join(' ')}
          >
            {open ? t('detail.statusOpen') : t('detail.statusSettled')}
          </span>
        </div>
        <span
          data-testid="receipt-total"
          className="text-[36px] leading-none font-extrabold tracking-[-0.02em]"
        >
          {money(receipt.totalCents)}
        </span>
        <div className="flex items-center justify-between gap-3 rounded-2xl bg-brand-dark px-4 py-3 text-white">
          <span className="text-[15px] text-[#d1fae5]">{owedLabel}</span>
          <span data-testid="receipt-owed" className="text-xl font-extrabold">
            {money(receipt.owedCents)}
          </span>
        </div>
        {receipt.editedAt && editor && (
          <p className="m-0 flex items-center gap-1.5 text-[13px] text-ink-muted">
            <PencilLine size={14} aria-hidden="true" />
            {t('detail.editedBy', {
              context: genderOf(editor),
              name: editor.name,
              date: longDate(dayOf(receipt.editedAt)),
            })}
          </p>
        )}
      </section>

      <Breakdown receipt={receipt} me={me} partner={partner} />
      <ItemList items={receipt.items} me={me} partner={partner} />
      {receipt.photoKey && <PhotoRow url={receiptPhotoUrl(receipt.id, receipt.photoKey)} />}

      {open ? (
        <div className="flex flex-col gap-2">
          {iPaid ? (
            <button
              type="button"
              onClick={onSettle}
              className="press h-[54px] w-full rounded-2xl bg-brand px-4 text-[17px] font-bold text-white"
            >
              {receipt.owedCents > 0
                ? t('detail.paid', {
                    context: genderOf(debtor),
                    name: debtor?.name ?? '',
                    amount: money(receipt.owedCents),
                  })
                : t('detail.close')}
            </button>
          ) : (
            <p className="m-0 rounded-2xl bg-card px-4 py-3.5 text-center text-[15px] text-ink-muted">
              {receipt.owedCents > 0
                ? t('detail.waitHint', { name: payer?.name ?? '' })
                : t('detail.closeHint', { name: payer?.name ?? '' })}
            </p>
          )}
          {receipt.createdBy === me.id && (
            <button
              type="button"
              onClick={onDelete}
              className="press flex h-[50px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold text-due-text"
            >
              <Trash2 size={18} aria-hidden="true" />
              {t('detail.delete')}
            </button>
          )}
        </div>
      ) : (
        receipt.settledAt && (
          <p className="m-0 flex items-center justify-center gap-2 rounded-2xl bg-brand-tint px-4 py-3.5 text-[15px] font-bold text-brand">
            <CheckCircle2 size={20} aria-hidden="true" />
            {t('detail.settledNote', { date: longDate(dayOf(receipt.settledAt)) })}
          </p>
        )
      )}
    </>
  )
}

/** One row per owner that has items: Skupno, then each person. */
function Breakdown({
  receipt,
  me,
  partner,
}: {
  receipt: ReceiptDetail
  me: Person
  partner: Person | null
}) {
  const { t } = useTranslation()
  const { money } = useFormat()
  const rows: { owner: Owner; cents: number }[] = [
    { owner: 'S' as const, cents: receipt.sCents },
    { owner: 'A' as const, cents: receipt.aCents },
    { owner: 'B' as const, cents: receipt.bCents },
  ].filter((row) => receipt.items.some((item) => item.owner === row.owner))

  return (
    <section
      aria-labelledby="breakdown-heading"
      className="flex flex-col gap-1 rounded-[20px] bg-card p-4"
    >
      <h2 id="breakdown-heading" className="m-0 mb-1 text-sm font-bold text-shared">
        {t('detail.breakdown')}
      </h2>
      <ul className="m-0 flex list-none flex-col p-0">
        {rows.map(({ owner, cents }) => {
          const count = receipt.items.filter((item) => item.owner === owner).length
          return (
            <li
              key={owner}
              className="flex items-center gap-3 border-b border-line py-2.5 last:border-b-0"
            >
              <OwnerBadge owner={owner} me={me} partner={partner} />
              <div className="flex min-w-0 flex-1 flex-col">
                <span className="truncate text-[15px] font-semibold">
                  {ownerName(owner, me, partner, t('detail.shared'))}
                </span>
                <span className="text-[13px] text-ink-muted">
                  {t('detail.itemCount', { count })}
                  {owner === 'S' && ` · ${t('detail.sharedEach', { amount: money(half(cents)) })}`}
                </span>
              </div>
              <span className="text-base font-bold">{money(cents)}</span>
            </li>
          )
        })}
      </ul>
    </section>
  )
}

function ItemList({
  items,
  me,
  partner,
}: {
  items: ReceiptItem[]
  me: Person
  partner: Person | null
}) {
  const { t } = useTranslation()
  const { money } = useFormat()
  const [expanded, setExpanded] = useState(false)
  const listId = useId()

  return (
    <section className="flex flex-col rounded-[20px] bg-card">
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded((v) => !v)}
        className="press flex h-14 items-center justify-between gap-3 rounded-[20px] px-4 text-[15px] font-bold"
      >
        {t('detail.allItems', { count: items.length })}
        <ChevronDown
          size={20}
          aria-hidden="true"
          className={`text-ink-muted transition-transform duration-300 ease-[var(--ease-ios)] ${expanded ? 'rotate-180' : ''}`}
        />
      </button>
      {/* Always rendered, so it can open and close smoothly (the row height animates). */}
      <div
        id={listId}
        aria-hidden={!expanded}
        inert={!expanded}
        className={`grid transition-[grid-template-rows,opacity] duration-300 ease-[var(--ease-ios)] ${expanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
      >
        <div className="min-h-0 overflow-hidden">
          <ul className="m-0 flex list-none flex-col px-4 pt-0 pb-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="flex items-center gap-3 border-t border-line py-2.5 text-[15px]"
              >
                <OwnerBadge owner={item.owner} me={me} partner={partner} small />
                <div className="flex min-w-0 flex-1 flex-col">
                  <span className="truncate">{item.name}</span>
                  {(item.quantityText || item.discountCents > 0) && (
                    <span className="text-[13px] text-ink-muted">
                      {[
                        item.quantityText,
                        item.discountCents > 0 &&
                          t('detail.discount', { amount: money(-item.discountCents) }),
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </span>
                  )}
                </div>
                <span className="font-semibold">{money(item.priceCents)}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  )
}

/** "Fotografija računa": a thumbnail that opens the photo full screen. */
function PhotoRow({ url }: { url: string }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="press flex items-center gap-3 rounded-[20px] bg-card px-4 py-3 text-left"
      >
        <img
          src={url}
          alt=""
          loading="lazy"
          className="size-11 shrink-0 rounded-[10px] bg-page object-cover"
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[15px] font-semibold">{t('detail.photo')}</span>
          <span className="truncate text-xs text-ink-muted">{t('detail.photoHint')}</span>
        </span>
        <ChevronRight size={20} className="shrink-0 text-ink-muted" aria-hidden="true" />
      </button>
      {open && <PhotoViewer src={url} label={t('detail.photo')} onClose={() => setOpen(false)} />}
    </>
  )
}

function ownerName(owner: Owner, me: Person, partner: Person | null, shared: string): string {
  if (owner === 'S') return shared
  return owner === me.id ? me.name : (partner?.name ?? owner)
}

function OwnerBadge({
  owner,
  me,
  partner,
  small = false,
}: {
  owner: Owner
  me: Person
  partner: Person | null
  small?: boolean
}) {
  const color = owner === 'S' ? 'bg-shared' : PERSON_CLASSES[owner].solid
  const letter = owner === 'S' ? 'S' : initialOf(ownerName(owner, me, partner, ''))
  return (
    <span
      aria-hidden="true"
      className={[
        'flex shrink-0 items-center justify-center rounded-full font-bold text-white',
        small ? 'size-6 text-[11px]' : 'size-9 text-sm',
        color,
      ].join(' ')}
    >
      {letter}
    </span>
  )
}

function SettleSheet({
  receipt,
  me,
  partner,
  ...sheet
}: {
  receipt: ReceiptDetail
  me: Person
  partner: Person | null
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  busy: boolean
  error: string | null
}) {
  const { t } = useTranslation()
  const { money } = useFormat()
  const amount = money(receipt.owedCents)
  const nothingOwed = receipt.owedCents === 0
  return (
    <ConfirmSheet
      {...sheet}
      title={
        nothingOwed
          ? t('detail.closeTitle')
          : t('detail.confirmTitle', {
              context: genderOf(partner),
              name: partner?.name ?? '',
              amount,
            })
      }
      confirmLabel={
        nothingOwed
          ? t('detail.closeYes')
          : t('detail.confirmYes', { context: genderOf(me), amount })
      }
    >
      {nothingOwed ? t('detail.closeBody') : t('detail.confirmBody')}
    </ConfirmSheet>
  )
}

function DeleteSheet({
  receipt,
  ...sheet
}: {
  receipt: ReceiptDetail
  open: boolean
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
  busy: boolean
  error: string | null
}) {
  const { t } = useTranslation()
  const { money } = useFormat()
  return (
    <ConfirmSheet
      {...sheet}
      danger
      title={t('detail.deleteTitle')}
      confirmLabel={t('detail.deleteYes')}
    >
      {t('detail.deleteBody', { store: receipt.store, amount: money(receipt.totalCents) })}
    </ConfirmSheet>
  )
}
