import { ChevronLeft, Image } from 'lucide-react'
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { todayIso } from '../../shared/dates'
import { parseAmount, splitReceipt, type Owner } from '../../shared/money'
import type { CreateReceiptInput, Person } from '../../shared/schemas'
import type { UserId } from '../../shared/users'
import { useAuth } from '../auth/context'
import { api, ApiError } from '../lib/api'
import { useFormat } from '../lib/format'
import { dativeOf, PERSON_CLASSES } from '../lib/people'
import { useApiData } from '../lib/useApiData'
import { DateField } from '../receipts/DateField'

const SHARED_CLASS = 'bg-shared'

/**
 * "Strošek brez računa": an expense without a receipt. It is saved as a receipt
 * with one item, so settling and statistics treat it like any other.
 */
export function ManualExpensePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { money } = useFormat()
  const { user, partner } = useAuth()
  const stores = useApiData<{ stores: string[] }>('/stores/recent')
  const ids = useId()

  const [amountText, setAmountText] = useState('')
  const [store, setStore] = useState('')
  const [description, setDescription] = useState('')
  const [date, setDate] = useState(todayIso)
  const [payer, setPayer] = useState<UserId>(user?.id ?? 'A')
  const [owner, setOwner] = useState<Owner>('S')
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
        : t('manual.iOwe', { name: dativeOf(partner) })

  const people: Person[] = partner ? [user, partner] : [user]

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setShowErrors(true)
    if (!amountValid || !storeValid || saving) return
    setSaving(true)
    setSaveError(null)
    const what = description.trim()
    const body: CreateReceiptInput = {
      source: 'manual',
      store: store.trim(),
      description: what || null,
      date,
      payer,
      totalCents: amount,
      items: [{ name: what || store.trim(), priceCents: amount, owner }],
    }
    try {
      await api('/receipts', { method: 'POST', body })
      void navigate('/', { replace: true })
    } catch (error) {
      const network = error instanceof ApiError && error.code === 'network'
      setSaveError(t(network ? 'manual.errors.network' : 'manual.errors.internal'))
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
            onClick={() => void navigate(-1)}
            className="press flex size-11 items-center justify-center rounded-full bg-card text-ink"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          <h1 className="m-0 truncate text-center text-[17px] font-bold">{t('manual.title')}</h1>
        </header>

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
              autoFocus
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
                      'press flex h-8 items-center rounded-full px-3 text-[13px] font-bold',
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
          <Choice legend={t('manual.payer')} columns={people.length}>
            {people.map((person) => (
              <ChoiceOption
                key={person.id}
                name="payer"
                checked={payer === person.id}
                onChange={() => setPayer(person.id)}
                selectedClass={PERSON_CLASSES[person.id].solid}
              >
                {person.name}
              </ChoiceOption>
            ))}
          </Choice>
          <Choice legend={t('manual.owner')} columns={people.length + 1}>
            {people.map((person) => (
              <ChoiceOption
                key={person.id}
                name="owner"
                checked={owner === person.id}
                onChange={() => setOwner(person.id)}
                selectedClass={PERSON_CLASSES[person.id].solid}
              >
                {person.name}
              </ChoiceOption>
            ))}
            <ChoiceOption
              name="owner"
              checked={owner === 'S'}
              onChange={() => setOwner('S')}
              selectedClass={SHARED_CLASS}
            >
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

        <button
          type="button"
          disabled
          className="flex min-h-16 items-center justify-center gap-2.5 rounded-[20px] border-2 border-dashed border-[#d4d4d8] bg-card text-[15px] font-bold text-shared disabled:cursor-not-allowed disabled:opacity-70"
        >
          <Image size={22} className="text-brand" aria-hidden="true" />
          {t('manual.photo')}
          <span className="rounded-full bg-brand-tint px-2 py-0.5 text-xs font-bold text-brand">
            {t('receipts.soon')}
          </span>
        </button>

        <div className="px-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pt-3 pb-[calc(env(safe-area-inset-bottom,0px)+12px)] backdrop-blur">
          <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2">
            {saveError && (
              <p role="alert" className="m-0 text-center text-sm font-semibold text-due-text">
                {saveError}
              </p>
            )}
            <button
              type="submit"
              disabled={saving}
              className="press h-[54px] w-full rounded-2xl bg-brand text-[17px] font-bold text-white disabled:opacity-60"
            >
              {saving ? t('manual.saving') : t('manual.save')}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}

function inputClass(invalid: boolean): string {
  return [
    'h-12 rounded-[14px] border-[1.5px] bg-[#fafafa] px-3.5 text-base font-semibold text-ink outline-none placeholder:font-medium placeholder:text-[#a1a1aa] focus:border-brand focus:ring-4 focus:ring-[#d1fae5]',
    invalid ? 'border-due' : 'border-[#d4d4d8]',
  ].join(' ')
}

function Card({ children, gap = 'gap-2' }: { children: ReactNode; gap?: string }) {
  return <section className={`flex flex-col rounded-[20px] bg-card p-4 ${gap}`}>{children}</section>
}

function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="m-0 text-sm font-semibold text-due-text">
      {children}
    </p>
  )
}

function Choice({
  legend,
  columns,
  children,
}: {
  legend: string
  columns: number
  children: ReactNode
}) {
  return (
    <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
      <legend className="mb-2 p-0 text-sm font-bold text-shared">{legend}</legend>
      <div
        className="grid gap-1 rounded-[14px] bg-page p-1"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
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
  selectedClass,
  children,
}: {
  name: string
  checked: boolean
  onChange: () => void
  selectedClass: string
  children: ReactNode
}) {
  return (
    <label
      className={[
        'relative flex h-11 cursor-pointer items-center justify-center truncate rounded-[11px] px-2 text-[15px] font-bold transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ink',
        checked ? `${selectedClass} text-white` : 'text-ink-muted',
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
