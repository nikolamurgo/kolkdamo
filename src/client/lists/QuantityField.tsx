import { ChevronDown } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { LIST_UNITS, stepQuantity, type ListUnit } from '../../shared/lists'
import { useFormat } from '../lib/format'
import { parseQuantity, quantityText, unitKey } from '../lib/lists'

/**
 * Amount and unit of an item: − / + around a number that can also be typed (0,5), and a
 * unit picker (the phone's own wheel). − never goes below one step.
 */
export function QuantityField({
  id,
  text,
  onTextChange,
  unit,
  onUnitChange,
  invalid = false,
  size = 'bar',
}: {
  id: string
  text: string
  onTextChange: (text: string) => void
  unit: ListUnit
  onUnitChange: (unit: ListUnit) => void
  invalid?: boolean
  /** `bar` in the add bar at the bottom, `sheet` with more room in a sheet. */
  size?: 'bar' | 'sheet'
}) {
  const { t } = useTranslation()
  const { lang } = useFormat()
  const height = size === 'bar' ? 'h-[46px]' : 'h-12'
  // In the bar every pixel goes to the item name; the sheet has room to spare.
  const stepWidth = size === 'bar' ? 'w-7' : 'w-11'

  const step = (direction: 1 | -1) => {
    const current = parseQuantity(text) ?? 1
    onTextChange(quantityText(stepQuantity(current, unit, direction), lang))
  }

  return (
    <div className={`flex shrink-0 items-center ${size === 'bar' ? 'gap-1' : 'gap-2'}`}>
      <div
        role="group"
        aria-label={t('lists.quantity')}
        className={[
          'flex items-center rounded-[14px] border-[1.5px] bg-[#fafafa] transition-colors duration-200',
          height,
          invalid ? 'border-due' : 'border-[#d4d4d8]',
        ].join(' ')}
      >
        <button
          type="button"
          aria-label={t('lists.less')}
          onClick={() => step(-1)}
          className={`press flex h-full ${stepWidth} items-center justify-center text-lg font-bold text-shared`}
        >
          −
        </button>
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          enterKeyHint="done"
          aria-label={t('lists.quantity')}
          aria-invalid={invalid || undefined}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onFocus={(e) => e.target.select()}
          className={[
            'h-full min-w-0 border-0 bg-transparent p-0 text-center text-[15px] font-bold text-ink outline-none',
            size === 'bar' ? 'w-8' : 'w-16',
          ].join(' ')}
        />
        <button
          type="button"
          aria-label={t('lists.more')}
          onClick={() => step(1)}
          className={`press flex h-full ${stepWidth} items-center justify-center text-lg font-bold text-shared`}
        >
          +
        </button>
      </div>
      <label className="relative flex">
        <span className="sr-only">{t('lists.unit')}</span>
        <select
          value={unit}
          onChange={(e) => onUnitChange(e.target.value as ListUnit)}
          className={[
            'press appearance-none rounded-[14px] border-[1.5px] border-[#d4d4d8] bg-[#fafafa] text-[15px] font-bold text-ink outline-none focus:border-brand',
            size === 'bar' ? 'pr-5 pl-2' : 'pr-7 pl-3',
            height,
          ].join(' ')}
        >
          {LIST_UNITS.map((u) => (
            <option key={u} value={u}>
              {t(unitKey(u))}
            </option>
          ))}
        </select>
        <ChevronDown
          size={14}
          strokeWidth={2.6}
          aria-hidden="true"
          className={`pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-muted ${size === 'bar' ? 'right-1.5' : 'right-2.5'}`}
        />
      </label>
    </div>
  )
}
