import { Plus } from 'lucide-react'
import { useId, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListUnit } from '../../shared/lists'
import { parseQuantity } from '../lib/lists'
import type { ItemChanges } from './ItemSheet'
import { QuantityField } from './QuantityField'

/**
 * The bar at the bottom of a list: name, amount, unit and the green add button. After
 * adding, it empties and keeps the keyboard open for the next item.
 */
export function AddItemBar({
  onAdd,
  message,
}: {
  onAdd: (item: ItemChanges) => void
  /** A problem saving the last change, shown above the bar. */
  message?: string | null
}) {
  const { t } = useTranslation()
  const ids = useId()
  const nameRef = useRef<HTMLInputElement>(null)
  const [name, setName] = useState('')
  const [amount, setAmount] = useState('1')
  const [unit, setUnit] = useState<ListUnit>('kos')
  const [quantityError, setQuantityError] = useState(false)
  const quantity = parseQuantity(amount)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    if (quantity === null) {
      setQuantityError(true)
      return
    }
    onAdd({ name: name.trim(), quantity, unit })
    setName('')
    setAmount('1')
    setUnit('kos')
    setQuantityError(false)
    nameRef.current?.focus()
  }

  return (
    <form
      onSubmit={submit}
      noValidate
      className="px-safe fixed inset-x-0 bottom-0 z-30 border-t border-line bg-white/95 pt-2.5 pb-[calc(env(safe-area-inset-bottom,0px)+10px)] backdrop-blur"
    >
      <div className="mx-auto flex w-full max-w-[480px] flex-col gap-2">
        {(quantityError && quantity === null) || message ? (
          <p role="alert" className="appear m-0 text-center text-sm font-semibold text-due-text">
            {quantityError && quantity === null ? t('lists.errors.quantity') : message}
          </p>
        ) : null}
        <div className="flex items-center gap-1.5">
          <label htmlFor={`${ids}-name`} className="sr-only">
            {t('lists.newItem')}
          </label>
          <input
            ref={nameRef}
            id={`${ids}-name`}
            autoComplete="off"
            enterKeyHint="send"
            maxLength={80}
            placeholder={t('lists.addPlaceholder')}
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-[46px] min-w-0 flex-1 rounded-[14px] border-[1.5px] border-[#d4d4d8] bg-[#fafafa] px-3 text-base font-medium text-ink outline-none placeholder:text-[#a1a1aa] focus:border-brand focus:ring-4 focus:ring-[#d1fae5]"
          />
          <QuantityField
            id={`${ids}-quantity`}
            text={amount}
            onTextChange={(text) => {
              setAmount(text)
              setQuantityError(false)
            }}
            unit={unit}
            onUnitChange={setUnit}
            invalid={quantityError && quantity === null}
          />
          <button
            type="submit"
            aria-label={t('lists.add')}
            disabled={!name.trim()}
            className="press flex size-[46px] shrink-0 items-center justify-center rounded-[14px] bg-brand text-white transition-opacity duration-200 disabled:opacity-50"
          >
            <Plus size={22} strokeWidth={2.6} aria-hidden="true" />
          </button>
        </div>
      </div>
    </form>
  )
}
