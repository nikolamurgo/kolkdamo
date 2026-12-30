import { Drawer } from '@heroui/react'
import { Trash2 } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { parseAmount, type Owner } from '../../shared/money'
import { inputClass } from '../lib/fields'
import { amountText, useFormat } from '../lib/format'
import { PERSON_CLASSES } from '../lib/people'
import { Choice, ChoiceOption, FieldError } from './form'

export type ReviewItemValues = { name: string; priceCents: number; owner: Owner }

/** Fixes what was misread on an item, deletes it, or adds one that is missing. */
export function ReviewItemSheet({
  item,
  owners,
  onOpenChange,
  onSave,
  onDelete,
}: {
  /** The item being edited, `new` to add one; null keeps the sheet closed. */
  item: ReviewItemValues | 'new' | null
  owners: { owner: Owner; name: string }[]
  onOpenChange: (open: boolean) => void
  onSave: (values: ReviewItemValues) => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  // The last item stays in the sheet while it slides away.
  const [shown, setShown] = useState(item)
  const [opened, setOpened] = useState(0)
  const [open, setOpen] = useState(false)
  if (item && item !== shown) setShown(item)
  if ((item !== null) !== open) {
    setOpen(item !== null)
    // Every opening starts with a fresh form, also for the same item.
    if (item) setOpened(opened + 1)
  }

  return (
    <Drawer isOpen={item !== null} onOpenChange={onOpenChange}>
      <Drawer.Backdrop>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
            <Drawer.Handle />
            <Drawer.Header>
              <Drawer.Heading className="text-[22px] font-extrabold tracking-tight">
                {t(shown === 'new' ? 'review.item.add' : 'review.item.edit')}
              </Drawer.Heading>
            </Drawer.Header>
            {shown && (
              <ItemForm
                key={opened}
                item={shown === 'new' ? null : shown}
                owners={owners}
                onCancel={() => onOpenChange(false)}
                onSave={onSave}
                onDelete={onDelete}
              />
            )}
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  )
}

function ItemForm({
  item,
  owners,
  onCancel,
  onSave,
  onDelete,
}: {
  item: ReviewItemValues | null
  owners: { owner: Owner; name: string }[]
  onCancel: () => void
  onSave: (values: ReviewItemValues) => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const { lang } = useFormat()
  const ids = useId()
  // A discount with no item before it is an item of its own, with a negative price. The
  // iPhone's number pad has no minus, so its amount is typed without one.
  const sign = item && item.priceCents < 0 ? -1 : 1
  const [name, setName] = useState(item?.name ?? '')
  const [price, setPrice] = useState(item ? amountText(item.priceCents * sign, lang) : '')
  const [owner, setOwner] = useState<Owner>(item?.owner ?? 'S')
  const [showErrors, setShowErrors] = useState(false)
  const cents = parseAmount(price)
  const nameInvalid = showErrors && !name.trim()
  const priceInvalid = showErrors && cents === null

  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (!name.trim() || cents === null) {
      setShowErrors(true)
      return
    }
    onSave({ name: name.trim(), priceCents: cents === 0 ? 0 : cents * sign, owner })
  }

  return (
    <form onSubmit={submit} noValidate className="contents">
      <Drawer.Body className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-name`} className="text-sm font-bold text-shared">
            {t('review.item.name')}
          </label>
          <input
            id={`${ids}-name`}
            autoComplete="off"
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={nameInvalid}
            aria-describedby={nameInvalid ? `${ids}-name-error` : undefined}
            className={inputClass(nameInvalid)}
          />
          {nameInvalid && (
            <FieldError id={`${ids}-name-error`}>{t('review.item.nameError')}</FieldError>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-price`} className="text-sm font-bold text-shared">
            {t(sign < 0 ? 'review.item.discountPrice' : 'review.item.price')} (€)
          </label>
          <input
            id={`${ids}-price`}
            inputMode="decimal"
            autoComplete="off"
            placeholder={amountText(0, lang)}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            aria-invalid={priceInvalid}
            aria-describedby={priceInvalid ? `${ids}-price-error` : undefined}
            className={inputClass(priceInvalid)}
          />
          {priceInvalid && (
            <FieldError id={`${ids}-price-error`}>{t('review.item.priceError')}</FieldError>
          )}
        </div>
        <Choice
          legend={t('review.item.owner')}
          columns={owners.length}
          selected={owners.findIndex((o) => o.owner === owner)}
          selectedClass={owner === 'S' ? 'bg-shared' : PERSON_CLASSES[owner].solid}
        >
          {owners.map((option) => (
            <ChoiceOption
              key={option.owner}
              name={`${ids}-owner`}
              checked={owner === option.owner}
              onChange={() => setOwner(option.owner)}
            >
              {option.owner === 'S' ? t('manual.shared') : option.name}
            </ChoiceOption>
          ))}
        </Choice>
      </Drawer.Body>
      <Drawer.Footer className="flex flex-col gap-1">
        <button
          type="submit"
          className="press h-[54px] w-full rounded-2xl bg-brand text-[17px] font-bold text-white"
        >
          {t(item ? 'review.item.save' : 'review.item.addButton')}
        </button>
        {item && (
          <button
            type="button"
            onClick={onDelete}
            className="press flex h-[50px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold text-due-text"
          >
            <Trash2 size={18} aria-hidden="true" />
            {t('review.item.delete')}
          </button>
        )}
        <button
          type="button"
          onClick={onCancel}
          className="press h-[50px] w-full rounded-2xl text-base font-bold text-brand"
        >
          {t('review.item.cancel')}
        </button>
      </Drawer.Footer>
    </form>
  )
}
