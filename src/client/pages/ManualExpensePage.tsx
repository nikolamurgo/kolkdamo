import { ChevronLeft, ListChecks } from 'lucide-react'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate, useParams, useSearchParams } from 'react-router'
import { todayIso } from '../../shared/dates'
import { parseAmount, splitReceipt, type Owner } from '../../shared/money'
import type { CreateReceiptInput, ListDetail, Person, ReceiptDetail } from '../../shared/schemas'
import type { UserId } from '../../shared/users'
import { useAuth } from '../auth/context'
import { api, ApiError } from '../lib/api'
import { useFormat } from '../lib/format'
import { receiptPhotoUrl } from '../lib/photo'
import { dativeOf, PERSON_CLASSES } from '../lib/people'
import { useApiData } from '../lib/useApiData'
import { useBack } from '../lib/useBack'
import { navigateWithDirection } from '../navigation'
import { DateField } from '../receipts/DateField'
import { PhotoField, type PhotoState } from '../receipts/PhotoField'
import { SegmentPill } from '../components/SegmentPill'
import { inputClass } from '../lib/fields'

const SHARED_CLASS = 'bg-shared'

/**
 * "Strošek brez računa": an expense without a receipt. It is saved as a receipt
 * with one item, so settling and statistics treat it like any other. With `?list=`
 * it is the receipt of that finished shopping list ("Zaključi in dodaj račun").
 */
export function ManualExpensePage() {
  const [params] = useSearchParams()
  return <ExpenseForm listId={params.get('list') || undefined} />
}

/** The same form, filled in from an open manual receipt; saving replaces it. */
export function EditExpensePage() {
  const { t } = useTranslation()
  const { id = '' } = useParams()
  const back = useBack(`/receipts/${encodeURIComponent(id)}`)
  const { lang } = useFormat()
  const detail = useApiData<{ receipt: ReceiptDetail }>(`/receipts/${encodeURIComponent(id)}`)
  const receipt = detail.data?.receipt

  if (detail.error && !receipt) {
    return (
      <FullScreenMessage
        message={t(detail.error.status === 404 ? 'detail.notFoundTitle' : 'detail.loadError')}
        onBack={back}
      />
    )
  }
  if (!receipt) return <div aria-busy="true" className="min-h-dvh bg-page" />
  const [item] = receipt.items
  if (receipt.status !== 'open' || receipt.source !== 'manual' || !item) {
    return <FullScreenMessage message={t('manual.errors.settled')} onBack={back} />
  }
  return (
    <ExpenseForm
      receiptId={receipt.id}
      initial={{
        amountText: amountInputText(receipt.totalCents, lang),
        store: receipt.store,
        description: receipt.description ?? '',
        date: receipt.date,
        payer: receipt.payer,
        owner: item.owner,
        photoUrl: receipt.photoKey ? receiptPhotoUrl(receipt.id, receipt.photoKey) : null,
      }}
    />
  )
}

/** 1240 → "12,40" (sl) or "12.40" (en), as a person would type it. */
function amountInputText(cents: number, lang: 'sl' | 'en'): string {
  const text = (cents / 100).toFixed(2)
  return lang === 'sl' ? text.replace('.', ',') : text
}

type FormValues = {
  amountText: string
  store: string
  description: string
  date: string
  payer: UserId
  owner: Owner
  /** The photo the receipt has now. */
  photoUrl: string | null
}

function ExpenseForm({
  receiptId,
  initial,
  listId,
}: {
  receiptId?: string
  initial?: FormValues
  listId?: string
}) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { money } = useFormat()
  const { user, partner } = useAuth()
  const stores = useApiData<{ stores: string[] }>('/stores/recent')
  const ids = useId()
  const editing = receiptId !== undefined
  const back = useBack(
    editing
      ? `/receipts/${encodeURIComponent(receiptId)}`
      : listId
        ? `/lists/${encodeURIComponent(listId)}`
        : '/',
  )
  // Only for its title; the server checks the list when the receipt is saved.
  const forList = useApiData<{ list: ListDetail }>(
    listId ? `/lists/${encodeURIComponent(listId)}` : null,
  ).data?.list

  const [amountText, setAmountText] = useState(initial?.amountText ?? '')
  const [store, setStore] = useState(initial?.store ?? '')
  const [description, setDescription] = useState(initial?.description ?? '')
  const [date, setDate] = useState(initial?.date ?? todayIso())
  const [payer, setPayer] = useState<UserId>(initial?.payer ?? user?.id ?? 'A')
  const [owner, setOwner] = useState<Owner>(initial?.owner ?? 'S')
  const hadPhoto = Boolean(initial?.photoUrl)
  const [photo, setPhoto] = useState<PhotoState>(
    initial?.photoUrl ? { state: 'saved', url: initial.photoUrl } : { state: 'none' },
  )
  const [showErrors, setShowErrors] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  if (!user) return null

  const amount = parseAmount(amountText)
  const amountValid = amount !== null && amount > 0
  const storeValid = store.trim().length > 0
  const owed = amountValid ? splitReceipt(payer, [{ owner, priceCents: amount }]).owed : 0
  const owedLabel =
    owed === 0
      ? t('manual.nobodyOwes')
      : payer === user.id
        ? t('manual.owedToMe', { name: partner?.name ?? '' })
        : t('manual.iOwe', { name: partner?.name ?? '', dative: dativeOf(partner) })

  const people: Person[] = partner ? [user, partner] : [user]

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setShowErrors(true)
    if (!amountValid || !storeValid || saving || photo.state === 'uploading') return
    if (photo.state === 'failed') {
      setSaveError(t('manual.errors.photoFailed'))
      return
    }
    setSaving(true)
    setSaveError(null)
    const what = description.trim()
    // A new photo sends its key; a removed one sends null; an unchanged one is left out.
    const photoKey =
      photo.state === 'ready' ? photo.key : photo.state === 'none' && hadPhoto ? null : undefined
    const body: CreateReceiptInput = {
      source: 'manual',
      store: store.trim(),
      description: what || null,
      date,
      payer,
      totalCents: amount,
      items: [{ name: what || store.trim(), priceCents: amount, owner }],
      ...(listId && { listId }),
      ...(photoKey !== undefined && { photoKey }),
    }
    try {
      if (editing) {
        await api(`/receipts/${encodeURIComponent(receiptId)}`, { method: 'PATCH', body })
        // Back to the receipt, which loads the saved version.
        back()
      } else {
        await api('/receipts', { method: 'POST', body })
        navigateWithDirection(navigate, '/', 'back', { replace: true })
      }
    } catch (error) {
      const code = error instanceof ApiError ? error.code : 'internal'
      setSaveError(
        t(
          code === 'network'
            ? 'manual.errors.network'
            : code === 'receipt_settled'
              ? 'manual.errors.settled'
              : code === 'list_has_receipt'
                ? 'manual.errors.listHasReceipt'
                : code === 'receipts_changed'
                  ? 'manual.errors.changed'
                  : 'manual.errors.internal',
        ),
      )
      setSaving(false)
    }
  }

  return (
    <div className="min-h-dvh bg-page">
      <form
        noValidate
        onSubmit={(event) => void submit(event)}
        className="pt-safe px-safe mx-auto flex w-full max-w-[480px] flex-col gap-3.5 pb-[calc(env(safe-area-inset-bottom,0px)+110px)]"
      >
        <header className="grid grid-cols-[44px_1fr_44px] items-center gap-2">
          <button
            type="button"
            aria-label={t('manual.back')}
            onClick={back}
            className="press flex size-11 items-center justify-center rounded-full bg-card text-ink"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <h1 className="m-0 truncate text-center text-[17px] font-bold">
            {editing ? t('manual.editTitle') : t('manual.title')}
          </h1>
        </header>

        {forList && (
          <p
            data-testid="for-list"
            className="appear m-0 flex items-center gap-2 self-center rounded-full bg-brand-tint px-3 py-1.5 text-[13px] font-semibold text-brand-dark"
          >
            <ListChecks size={16} className="shrink-0" aria-hidden="true" />
            <span className="truncate">{t('manual.forList', { title: forList.title })}</span>
          </p>
        )}

        <Card>
          <label htmlFor={`${ids}-amount`} className="text-sm font-bold text-shared">
            {t('manual.amount')}
          </label>
          <div
            className={[
              'flex h-[72px] items-center gap-2.5 rounded-2xl border-2 bg-card px-[18px] focus-within:border-brand focus-within:shadow-[0_0_0_4px_#d1fae5]',
              showErrors && !amountValid ? 'border-due' : 'border-[#d4d4d8]',
            ].join(' ')}
          >
            <input
              id={`${ids}-amount`}
              inputMode="decimal"
              autoComplete="off"
              enterKeyHint="next"
              placeholder="0,00"
              autoFocus={!editing}
              value={amountText}
              onChange={(e) => setAmountText(e.target.value)}
              aria-invalid={showErrors && !amountValid}
              aria-describedby={showErrors && !amountValid ? `${ids}-amount-error` : undefined}
              className="h-full min-w-0 flex-1 border-0 bg-transparent p-0 text-[40px] font-extrabold tracking-[-0.02em] text-ink outline-none placeholder:text-[#a1a1aa]"
            />
            <span aria-hidden="true" className="shrink-0 text-[28px] leading-none text-ink-muted">
              €
            </span>
          </div>
          {showErrors && !amountValid && (
            <FieldError id={`${ids}-amount-error`}>{t('manual.errors.amount')}</FieldError>
          )}
        </Card>

        <Card gap="gap-3.5">
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${ids}-store`} className="text-sm font-bold text-shared">
              {t('manual.where')}
            </label>
            <input
              id={`${ids}-store`}
              autoComplete="off"
              maxLength={60}
              placeholder={t('manual.wherePlaceholder')}
              value={store}
              onChange={(e) => setStore(e.target.value)}
              aria-invalid={showErrors && !storeValid}
              aria-describedby={showErrors && !storeValid ? `${ids}-store-error` : undefined}
              className={inputClass(showErrors && !storeValid)}
            />
            {showErrors && !storeValid && (
              <FieldError id={`${ids}-store-error`}>{t('manual.errors.store')}</FieldError>
            )}
            {stores.data && (
              <div
                role="group"
                aria-label={t('manual.recentStores')}
                className="flex flex-wrap gap-1.5"
              >
                {stores.data.stores.map((name) => (
                  <button
                    key={name}
                    type="button"
                    aria-pressed={store === name}
                    onClick={() => setStore(name)}
                    className={[
                      'press flex h-8 max-w-full items-center truncate rounded-full px-3 text-[13px] font-bold transition-colors duration-200',
                      store === name ? 'bg-brand text-white' : 'bg-page text-shared',
                    ].join(' ')}
                  >
                    {name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor={`${ids}-what`} className="text-sm font-bold text-shared">
              {t('manual.what')}{' '}
              <span className="font-semibold text-ink-muted">({t('manual.optional')})</span>
            </label>
            <input
              id={`${ids}-what`}
              autoComplete="off"
              maxLength={200}
              placeholder={t('manual.whatPlaceholder')}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className={inputClass(false)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <span id={`${ids}-date-label`} className="text-sm font-bold text-shared">
              {t('manual.date')}
            </span>
            <DateField id={`${ids}-date`} value={date} onChange={setDate} />
          </div>
        </Card>

        <Card gap="gap-3.5">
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
          <Choice
            legend={t('manual.owner')}
            columns={people.length + 1}
            selected={owner === 'S' ? people.length : people.findIndex((p) => p.id === owner)}
            selectedClass={owner === 'S' ? SHARED_CLASS : PERSON_CLASSES[owner].solid}
          >
            {people.map((person) => (
              <ChoiceOption
                key={person.id}
                name="owner"
                checked={owner === person.id}
                onChange={() => setOwner(person.id)}
              >
                {person.name}
              </ChoiceOption>
            ))}
            <ChoiceOption name="owner" checked={owner === 'S'} onChange={() => setOwner('S')}>
              {t('manual.shared')}
            </ChoiceOption>
          </Choice>
          <div
            aria-live="polite"
            className="flex items-center justify-between gap-3 rounded-2xl bg-brand-dark px-4 py-3.5 text-white"
          >
            <span className="text-[15px] text-[#d1fae5]">{owedLabel}</span>
            <span className="text-2xl font-extrabold tracking-[-0.02em]">{money(owed)}</span>
          </div>
        </Card>

        <PhotoField
          value={photo}
          onChange={(next) => {
            setPhoto(next)
            if (next.state !== 'failed') setSaveError(null)
          }}
        />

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
              disabled={saving || photo.state === 'uploading'}
              className="press h-[54px] w-full rounded-2xl bg-brand text-[17px] font-bold text-white disabled:opacity-50"
            >
              {photo.state === 'uploading'
                ? t('manual.savingPhoto')
                : saving
                  ? t('manual.saving')
                  : editing
                    ? t('manual.saveChanges')
                    : t('manual.save')}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}

function FullScreenMessage({ message, onBack }: { message: string; onBack: () => void }) {
  const { t } = useTranslation()
  return (
    <div className="pt-safe px-safe flex min-h-dvh flex-col items-center justify-center gap-4 bg-page text-center">
      <p role="alert" className="m-0 max-w-[320px] text-[15px] text-ink-muted">
        {message}
      </p>
      <button
        type="button"
        onClick={onBack}
        className="press h-11 rounded-2xl bg-brand px-5 text-[15px] font-bold text-white"
      >
        {t('manual.back')}
      </button>
    </div>
  )
}

function Card({ children, gap = 'gap-2' }: { children: ReactNode; gap?: string }) {
  return <section className={`flex flex-col rounded-[20px] bg-card p-4 ${gap}`}>{children}</section>
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="appear m-0 text-sm font-semibold text-due-text">
      {children}
    </p>
  )
}

function Choice({
  legend,
  columns,
  selected,
  selectedClass,
  children,
}: {
  legend: string
  columns: number
  /** Index of the checked option, for the sliding pill. */
  selected: number
  selectedClass: string
  children: ReactNode
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-sm font-bold text-shared">{legend}</legend>
      <div
        className="relative grid gap-1 rounded-[14px] bg-page p-1"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        <SegmentPill count={columns} index={selected} className={selectedClass} />
        {children}
      </div>
    </fieldset>
  )
}

/** A segmented-control option: a real radio button under a styled label. */
function ChoiceOption({
  name,
  checked,
  onChange,
  children,
}: {
  name: string
  checked: boolean
  onChange: () => void
  children: ReactNode
}) {
  return (
    <label
      data-checked={checked || undefined}
      className={[
        'relative flex h-11 cursor-pointer items-center justify-center truncate rounded-[11px] px-2 text-[15px] font-bold transition-colors duration-300 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink',
        checked ? 'text-white' : 'text-ink-muted',
      ].join(' ')}
    >
      <input
        type="radio"
        name={name}
        checked={checked}
        onChange={onChange}
        className="absolute inset-0 m-0 cursor-pointer opacity-0"
      />
      {children}
    </label>
  )
}
