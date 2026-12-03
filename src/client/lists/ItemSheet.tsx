import { Drawer } from '@heroui/react'
import { Trash2 } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListUnit } from '../../shared/lists'
import type { ListItem } from '../../shared/schemas'
import { inputClass } from '../lib/fields'
import { useFormat } from '../lib/format'
import { parseQuantity, quantityText } from '../lib/lists'
import { QuantityField } from './QuantityField'

export type ItemChanges = { name: string; quantity: number; unit: ListUnit }

/** Uredi artikel: name, amount and unit, or delete it. */
export function ItemSheet({
  item,
  onOpenChange,
  onSave,
  onDelete,
}: {
  /** The item being edited; null keeps the sheet closed. */
  item: ListItem | null
  onOpenChange: (open: boolean) => void
  onSave: (item: ListItem, changes: ItemChanges) => void
  onDelete: (item: ListItem) => void
}) {
  const { t } = useTranslation()
  // The last item stays in the sheet while it slides away.
  const [shown, setShown] = useState(item)
  if (item && item !== shown) setShown(item)

  return (
    <Drawer isOpen={item !== null} onOpenChange={onOpenChange}>
      <Drawer.Backdrop>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
            <Drawer.Handle />
            <Drawer.Header>
              <Drawer.Heading className="text-[22px] font-extrabold tracking-tight">
                {t('lists.editItem')}
              </Drawer.Heading>
            </Drawer.Header>
            {shown && (
              <ItemForm
                key={shown.id}
                item={shown}
                onCancel={() => onOpenChange(false)}
                onSave={(changes) => onSave(shown, changes)}
                onDelete={() => onDelete(shown)}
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
  onCancel,
  onSave,
  onDelete,
}: {
  item: ListItem
  onCancel: () => void
  onSave: (changes: ItemChanges) => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const { lang } = useFormat()
  const ids = useId()
  const [name, setName] = useState(item.name)
  const [amount, setAmount] = useState(quantityText(item.quantity, lang))
  const [unit, setUnit] = useState<ListUnit>(item.unit)
  const [showErrors, setShowErrors] = useState(false)
  const quantity = parseQuantity(amount)
  const nameValid = name.trim().length > 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!nameValid || quantity === null) {
      setShowErrors(true)
      return
    }
    onSave({ name: name.trim(), quantity, unit })
  }

  return (
    <form onSubmit={submit} noValidate className="contents">
      <Drawer.Body className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-name`} className="text-sm font-bold text-shared">
            {t('lists.itemName')}
          </label>
          <input
            id={`${ids}-name`}
            autoComplete="off"
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={showErrors && !nameValid}
            className={inputClass(showErrors && !nameValid)}
          />
          {showErrors && !nameValid && (
            <p className="appear m-0 text-sm font-semibold text-due-text">
              {t('lists.errors.itemName')}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-bold text-shared">{t('lists.quantity')}</span>
          <QuantityField
            id={`${ids}-quantity`}
            size="sheet"
            text={amount}
            onTextChange={setAmount}
            unit={unit}
            onUnitChange={setUnit}
            invalid={showErrors && quantity === null}
          />
          {showErrors && quantity === null && (
            <p className="appear m-0 text-sm font-semibold text-due-text">
              {t('lists.errors.quantity')}
            </p>
          )}
        </div>
      </Drawer.Body>
      <Drawer.Footer className="flex flex-col gap-1">
        <button
          type="submit"
          className="press h-[54px] w-full rounded-2xl bg-brand text-[17px] font-bold text-white"
        >
          {t('lists.save')}
        </button>
        <button
          type="button"
          onClick={onDelete}
          className="press flex h-[50px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold text-due-text"
        >
          <Trash2 size={18} aria-hidden="true" />
          {t('lists.deleteItem')}
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="press h-[50px] w-full rounded-2xl text-base font-bold text-brand"
        >
          {t('lists.cancel')}
        </button>
      </Drawer.Footer>
    </form>
  )
}
