import { Check, ChevronLeft, Image, ListChecks, Plus, TriangleAlert } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useBlocker, useNavigate } from 'react-router'
import { half, splitReceipt, sumDifference, type Owner } from '../../shared/money'
import type { ReceiptDraft } from '../../shared/receipt-draft'
import {
  MAX_ITEMS,
  type CreateReceiptInput,
  type ListDetail,
  type Person,
} from '../../shared/schemas'
import type { UserId } from '../../shared/users'
import { useAuth } from '../auth/context'
import { PhotoViewer } from '../components/PhotoViewer'
import { api, ApiError } from '../lib/api'
import { inputClass } from '../lib/fields'
import { useFormat } from '../lib/format'
import { dativeOf, initialOf, PERSON_CLASSES } from '../lib/people'
import { useApiData } from '../lib/useApiData'
import { navigateWithDirection } from '../navigation'
import { ConfirmSheet } from './ConfirmSheet'
import { DateField } from './DateField'
import { Card, Choice, ChoiceOption, FieldError } from './form'
import { ReviewItemSheet, type ReviewItemValues } from './ReviewItemSheet'

type ReviewItem = ReviewItemValues & {
  key: number
  quantityText: string | null
  discountCents: number
  /** Changed by hand, so a discount that did not fit it counts as dealt with. */
  edited: boolean
}

export type ReviewInitial = {
  store: string | null
  date: string | null
  /** A draft has no payer or owners yet: it starts with you, and everything shared. */
  payer?: UserId
  description?: string | null
  items: {
    name: string
    quantityText: string | null
    priceCents: number
    discountCents: number
    owner?: Owner
  }[]
}

const ERROR_TEXT: Partial<Record<ApiError['code'], string>> = {
  network: 'review.errors.network',
  receipt_settled: 'review.errors.settled',
  list_has_receipt: 'review.errors.listHasReceipt',
  receipts_changed: 'review.errors.changed',
}

/**
 * Pregled računa: the shop, date and payer, whose each item is, and whether the items add up
 * to the receipt. Saves a receipt read from a photo, or the changes to an open one.
 */
export function ReviewForm({
  receiptId,
  initial,
  printed,
  photo,
  photoUrl,
  listId,
  onBack,
  onDone,
}: {
  /** Set when editing a saved receipt. */
  receiptId?: string
  initial: ReviewInitial
  /** What the receipt itself says, for the sum check. Not known any more once it is saved. */
  printed?: Pick<ReceiptDraft, 'totalCents' | 'skippedDiscounts' | 'warnings'>
  photo?: { key: string; provider: string }
  photoUrl: string | null
  listId?: string
  onBack: () => void
  /** The new receipt was saved or thrown away. */
  onDone?: () => void
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { money } = useFormat()
  const { user, partner } = useAuth()
  const ids = useId()
  const editing = receiptId !== undefined
  // Only for its title; the server checks the list when the receipt is saved.
  const forList = useApiData<{ list: ListDetail }>(
    listId ? `/lists/${encodeURIComponent(listId)}` : null,
  ).data?.list

  const [store, setStore] = useState(initial.store ?? '')
  const [date, setDate] = useState(initial.date)
  const [payer, setPayer] = useState<UserId>(initial.payer ?? user?.id ?? 'A')
  const [items, setItems] = useState<ReviewItem[]>(() =>
    initial.items.map(({ name, quantityText, priceCents, discountCents, owner }, key) => ({
      key,
      name,
      quantityText,
      priceCents,
      discountCents,
      owner: owner ?? 'S',
      edited: false,
    })),
  )
  const nextKey = useRef(initial.items.length)
  /** The item in the sheet; `new` adds one. */
  const [sheet, setSheet] = useState<ReviewItem | 'new' | null>(null)
  const [viewing, setViewing] = useState(false)
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  // A new receipt isn't saved anywhere yet, so leaving (also with a swipe) asks first.
  const leaving = useRef(false)
  const [asking, setAsking] = useState(false)
  const blocker = useBlocker(
    ({ nextLocation }) => !editing && !leaving.current && nextLocation.pathname !== '/login',
  )
  const discard = () => {
    leaving.current = true
    if (blocker.state === 'blocked') blocker.proceed()
    else {
      setAsking(false)
      onBack()
    }
    onDone?.()
  }

  if (!user) return null

  const people: Person[] = partner ? [user, partner] : [user]
  const owners: { owner: Owner; name: string; letter: string }[] = [
    ...people.map((p) => ({ owner: p.id, name: p.name, letter: initialOf(p.name) })),
    { owner: 'S', name: t('review.shared'), letter: 'S' },
  ]
  const nameOf = (owner: Owner) => owners.find((o) => o.owner === owner)?.name ?? owner

  const split = splitReceipt(payer, items)
  const totals: Record<Owner, number> = { A: split.a, B: split.b, S: split.s }
  const difference =
    printed && printed.totalCents !== null ? sumDifference(split.total, printed.totalCents) : null
  // A discount larger than its item was left out. It must be dealt with before saving,
  // unless the receipt adds up without it.
  const openDiscounts =
    printed && difference !== 0
      ? printed.skippedDiscounts.filter((d) => items.some((i) => i.key === d.item && !i.edited))
      : []

  const storeValid = store.trim().length > 0
  const problem = (() => {
    if (items.length === 0) return t('review.errors.noItems')
    const [discount] = openDiscounts
    if (discount) {
      const item = items.find((i) => i.key === discount.item)
      return t('review.errors.discount', { name: item?.name ?? '' })
    }
    const [first] = split.problems
    if (first?.kind === 'negative_owner_total') {
      return t('review.errors.negative', { owner: nameOf(first.owner) })
    }
    return first ? t('review.errors.total') : null
  })()

  const owedLabel =
    split.owed <= 0
      ? t('manual.nobodyOwes')
      : payer === user.id
        ? t('manual.owedToMe', { name: partner?.name ?? '' })
        : t('manual.iOwe', { name: partner?.name ?? '', dative: dativeOf(partner) })

  const change = (next: ReviewItem[]) => {
    setItems(next)
    setSaveError(null)
  }
  const setOwner = (key: number | 'all', owner: Owner) =>
    change(items.map((item) => (key === 'all' || item.key === key ? { ...item, owner } : item)))

  const saveItem = (values: ReviewItemValues) => {
    if (sheet === 'new') {
      const added = { quantityText: null, discountCents: 0, edited: true, key: nextKey.current++ }
      change([...items, { ...added, ...values }])
    } else if (sheet) {
      change(items.map((i) => (i.key === sheet.key ? { ...i, ...values, edited: true } : i)))
    }
    setSheet(null)
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (saving) return
    setShowErrors(true)
    if (!storeValid || !date || problem) {
      setSaveError(problem ?? t('review.errors.check'))
      return
    }
    setSaving(true)
    setSaveError(null)
    const body: CreateReceiptInput = {
      source: 'photo',
      store: store.trim(),
      description: initial.description ?? null,
      date,
      payer,
      // What the items add up to is what is split, also when the photo said something else.
      totalCents: split.total,
      items: items.map(({ name, quantityText, priceCents, discountCents, owner }) => ({
        name,
        quantityText,
        priceCents,
        discountCents,
        owner,
      })),
      ...(photo && { photoKey: photo.key, ocrProvider: photo.provider }),
      ...(listId && { listId }),
    }
    try {
      if (editing) {
        await api(`/receipts/${encodeURIComponent(receiptId)}`, { method: 'PATCH', body })
        // Back to the receipt, which loads the saved version.
        onBack()
      } else {
        await api('/receipts', { method: 'POST', body })
        leaving.current = true
        navigateWithDirection(navigate, '/', 'back', { replace: true })
        onDone?.()
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'internal'
      setSaveError(t(ERROR_TEXT[code] ?? 'review.errors.internal'))
      setSaving(false)
    }
  }

  return (
    <div className="min-h-dvh bg-page">
      <form
        noValidate
        onSubmit={(event) => void submit(event)}
        className="pt-safe px-safe mx-auto flex w-full max-w-[480px] flex-col gap-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+130px)]"
      >
        <header className="grid grid-cols-[44px_1fr_44px] items-center gap-2">
          <button
            type="button"
            aria-label={t('review.back')}
            onClick={() => (editing ? onBack() : setAsking(true))}
            className="press flex size-11 items-center justify-center rounded-full bg-card text-ink"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <h1 className="m-0 truncate text-center text-[17px] font-bold">
            {t(editing ? 'review.editTitle' : 'review.title')}
          </h1>
        </header>

        {forList && (
          <p
            data-testid="for-list"
            className="appear m-0 flex max-w-full items-center gap-2 self-center rounded-full bg-brand-tint px-3 py-1.5 text-[13px] font-semibold text-brand-dark"
          >
            <ListChecks size={16} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{t('manual.forList', { title: forList.title })}</span>
          </p>
        )}

        <section className="flex gap-3.5 rounded-[20px] bg-card p-3.5">
          <button
            type="button"
            aria-label={t('manual.photoOpen')}
            disabled={!photoUrl}
            onClick={() => setViewing(true)}
            className="press flex w-[76px] shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-page"
          >
            {photoUrl ? (
              <img src={photoUrl} alt="" className="h-[146px] w-full object-cover object-top" />
            ) : (
              <Image size={24} className="text-ink-muted" aria-hidden="true" />
            )}
          </button>
          <div className="flex min-w-0 flex-1 flex-col gap-2.5">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${ids}-store`} className="text-[13px] font-bold text-shared">
                {t('review.store')}
              </label>
              <input
                id={`${ids}-store`}
                autoComplete="off"
                maxLength={60}
                placeholder={t('review.storePlaceholder')}
                value={store}
                onChange={(e) => setStore(e.target.value)}
                aria-invalid={showErrors && !storeValid}
                aria-describedby={showErrors && !storeValid ? `${ids}-store-error` : undefined}
                className={`w-full min-w-0 ${inputClass(showErrors && !storeValid)}`}
              />
              {showErrors && !storeValid && (
                <FieldError id={`${ids}-store-error`}>{t('review.errors.store')}</FieldError>
              )}
            </div>
            <div className="flex flex-col gap-1">
              <span id={`${ids}-date-label`} className="text-[13px] font-bold text-shared">
                {t('review.date')}
              </span>
              <DateField
                id={`${ids}-date`}
                value={date}
                onChange={setDate}
                placeholder={t('review.datePlaceholder')}
              />
              {showErrors && !date && (
                <FieldError id={`${ids}-date-error`}>{t('review.errors.date')}</FieldError>
              )}
            </div>
          </div>
        </section>

        <Card>
          <Choice
            legend={t('manual.payer')}
            columns={people.length}
            selected={people.findIndex((p) => p.id === payer)}
            selectedClass={PERSON_CLASSES[payer].solid}
          >
            {people.map((person) => (
              <ChoiceOption
                key={person.id}
                name="payer"
                checked={payer === person.id}
                onChange={() => setPayer(person.id)}
              >
                {person.name}
              </ChoiceOption>
            ))}
          </Choice>
        </Card>

        <section
          aria-labelledby={`${ids}-items`}
          className="flex flex-col rounded-[20px] bg-card px-3.5 pt-1.5 pb-1"
        >
          <div className="flex items-center justify-between gap-2 border-b border-page py-2">
            <h2 id={`${ids}-items`} className="m-0 text-base font-bold">
              {t('review.items', { count: items.length })}
            </h2>
            <div className="flex items-center gap-1.5">
              <span className="text-[13px] text-ink-muted">{t('review.all')}</span>
              {owners.map(({ owner, name, letter }) => (
                <button
                  key={owner}
                  type="button"
                  aria-label={t('review.allTo', { owner: name })}
                  onClick={() => setOwner('all', owner)}
                  className={[
                    'press h-9 w-10 rounded-[10px] text-[13px] font-bold',
                    owner === 'S'
                      ? 'bg-page text-shared'
                      : `${PERSON_CLASSES[owner].tint} ${PERSON_CLASSES[owner].text}`,
                  ].join(' ')}
                >
                  {letter}
                </button>
              ))}
            </div>
          </div>

          <ul className="m-0 flex list-none flex-col p-0">
            {items.map((item) => {
              const skipped = openDiscounts.filter((d) => d.item === item.key)
              return (
                <li
                  key={item.key}
                  data-testid="review-item"
                  className="flex items-center gap-2.5 border-b border-page py-2"
                >
                  <button
                    type="button"
                    aria-label={t('review.editItem', { name: item.name })}
                    onClick={() => setSheet(item)}
                    className="press flex min-h-11 min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="line-clamp-2 text-[15px] leading-tight font-semibold break-words">
                        {item.name}
                      </span>
                      {item.quantityText && (
                        <span className="text-xs text-ink-muted">{item.quantityText}</span>
                      )}
                      {item.discountCents > 0 && (
                        <span className="text-xs text-brand">
                          {t('review.discount', { amount: money(-item.discountCents) })}
                        </span>
                      )}
                      {skipped.map((d, index) => (
                        <span key={index} className="text-xs font-semibold text-due-text">
                          {t('review.skippedDiscount', { amount: money(-d.cents) })}
                        </span>
                      ))}
                    </span>
                    <span className="shrink-0 text-right text-[15px] font-bold">
                      {money(item.priceCents)}
                    </span>
                  </button>
                  <div
                    role="group"
                    aria-label={t('review.itemOwner', { name: item.name })}
                    className="flex shrink-0 gap-[3px] rounded-xl bg-page p-[3px]"
                  >
                    {owners.map(({ owner, name, letter }) => {
                      const selected = item.owner === owner
                      const color = owner === 'S' ? 'bg-shared' : PERSON_CLASSES[owner].solid
                      return (
                        <button
                          key={owner}
                          type="button"
                          aria-label={`${item.name}: ${name}`}
                          aria-pressed={selected}
                          onClick={() => setOwner(item.key, owner)}
                          className={[
                            'press size-[38px] rounded-[9px] text-sm font-bold transition-colors duration-200',
                            selected ? `${color} text-white` : 'text-ink-muted',
                          ].join(' ')}
                        >
                          {letter}
                        </button>
                      )
                    })}
                  </div>
                </li>
              )
            })}
          </ul>

          {items.length < MAX_ITEMS && (
            <button
              type="button"
              onClick={() => setSheet('new')}
              className="press flex min-h-12 items-center gap-2 border-b border-page text-[15px] font-bold text-brand"
            >
              <Plus size={18} strokeWidth={2.4} aria-hidden="true" />
              {t('review.addItem')}
            </button>
          )}
          <ul className="m-0 flex list-none flex-wrap gap-x-3.5 gap-y-1 px-0 py-3 text-xs text-ink-muted">
            {people.map((person) => (
              <li key={person.id} className="flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`size-2.5 rounded-[3px] ${PERSON_CLASSES[person.id].solid}`}
                />
                {initialOf(person.name)} = {person.name}
              </li>
            ))}
            <li className="flex items-center gap-1.5">
              <span aria-hidden="true" className="size-2.5 rounded-[3px] bg-shared" />
              {t('review.legendShared')}
            </li>
          </ul>
        </section>

        <Card gap="gap-2.5">
          <dl className="m-0 flex flex-col gap-2.5 text-sm">
            {(['S', ...people.map((p) => p.id)] as Owner[]).map((owner) => {
              const count = items.filter((item) => item.owner === owner).length
              return (
                <SummaryRow
                  key={owner}
                  label={t('review.ownerTotal', {
                    owner:
                      owner === 'S'
                        ? t('review.sharedTotal')
                        : t('review.onlyTotal', { name: nameOf(owner) }),
                    items: t('detail.itemCount', { count }),
                  })}
                  value={
                    owner === 'S'
                      ? t('review.sharedEach', {
                          amount: money(totals.S),
                          half: money(half(totals.S)),
                        })
                      : money(totals[owner])
                  }
                />
              )
            })}
            <div className="border-t border-page pt-2.5">
              <SummaryRow strong label={t('review.total')} value={money(split.total)} />
            </div>
          </dl>
          {printed && <SumCheck difference={difference} printed={printed} />}
          <div
            aria-live="polite"
            className="mt-1 flex items-center justify-between gap-3 rounded-2xl bg-brand-dark px-4 py-3.5 text-white"
          >
            <span className="text-[15px] text-[#d1fae5]">{owedLabel}</span>
            <span
              data-testid="review-owed"
              className="shrink-0 text-2xl font-extrabold tracking-[-0.02em]"
            >
              {money(Math.max(0, split.owed))}
            </span>
          </div>
        </Card>

        <div className="px-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] backdrop-blur">
          <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2">
            {saveError && (
              <p
                role="alert"
                className="appear m-0 text-center text-sm font-semibold text-due-text"
              >
                {saveError}
              </p>
            )}
            <button
              type="submit"
              disabled={saving}
              className="press h-[54px] w-full rounded-2xl bg-brand text-[17px] font-bold text-white disabled:opacity-50"
            >
              {saving
                ? t('review.saving')
                : editing
                  ? t('review.saveChanges')
                  : t(difference ? 'review.saveAnyway' : 'review.save')}
            </button>
          </div>
        </div>
      </form>

      <ReviewItemSheet
        item={sheet}
        owners={owners}
        onOpenChange={(open) => !open && setSheet(null)}
        onSave={saveItem}
        onDelete={() => {
          if (sheet && sheet !== 'new') change(items.filter((i) => i.key !== sheet.key))
          setSheet(null)
        }}
      />
      <ConfirmSheet
        open={asking || blocker.state === 'blocked'}
        onOpenChange={(open) => {
          if (open) return
          setAsking(false)
          if (blocker.state === 'blocked') blocker.reset()
        }}
        danger
        title={t('review.discardTitle')}
        confirmLabel={t('review.discardYes')}
        onConfirm={discard}
        busy={false}
        error={null}
      >
        {t('review.discardBody')}
      </ConfirmSheet>
      {viewing && photoUrl && (
        <PhotoViewer
          src={photoUrl}
          label={t('manual.photoTitle')}
          onClose={() => setViewing(false)}
        />
      )}
    </div>
  )
}

function SummaryRow({
  label,
  value,
  strong = false,
}: {
  label: string
  value: string
  strong?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="flex min-w-0 items-center text-ink-muted">{label}</dt>
      <dd className={`m-0 shrink-0 ${strong ? 'text-base font-bold' : 'font-semibold'}`}>
        {value}
      </dd>
    </div>
  )
}

/** "Vsota se ujema", or by how much the items differ from the receipt. */
function SumCheck({
  difference,
  printed,
}: {
  difference: number | null
  printed: Pick<ReceiptDraft, 'totalCents' | 'warnings'>
}) {
  const { t } = useTranslation()
  const { money } = useFormat()
  if (difference === 0) {
    return (
      <p
        role="status"
        className="appear m-0 flex items-center gap-1.5 text-[13px] font-semibold text-brand"
      >
        <Check size={16} strokeWidth={2.6} className="shrink-0" aria-hidden="true" />
        {t('review.matches')}
      </p>
    )
  }
  return (
    <div
      role="status"
      className="appear flex gap-2 rounded-2xl bg-due-tint px-3 py-2.5 text-[13px] text-due-dark"
    >
      <TriangleAlert size={18} className="shrink-0" aria-hidden="true" />
      <p className="m-0">
        {difference === null || printed.totalCents === null ? (
          t('review.totalUnknown')
        ) : (
          <>
            <strong>
              {t(difference > 0 ? 'review.tooMuch' : 'review.tooLittle', {
                amount: money(Math.abs(difference)),
                total: money(printed.totalCents),
              })}
            </strong>{' '}
            {printed.warnings.includes('voucher_unassigned') && `${t('review.voucher')} `}
            {t('review.mismatchHint')}
          </>
        )}
      </p>
    </div>
  )
}
