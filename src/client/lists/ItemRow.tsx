import { Check, Trash2 } from 'lucide-react'
import { useRef, useState, type PointerEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListItem, Person } from '../../shared/schemas'
import { useFormat } from '../lib/format'
import { quantityText, unitKey } from '../lib/lists'
import { genderOf, initialOf, PERSON_CLASSES } from '../lib/people'

/** How far the row slides to show Izbriši, and how far a swipe must go to stay open. */
export const SWIPE_WIDTH = 88
const SWIPE_OPEN_AT = SWIPE_WIDTH / 2

/**
 * One item. The circle ticks it, the name opens the edit sheet, and a swipe to the left
 * shows a red Izbriši behind it. Vertical scrolling stays with the page.
 */
export function ItemRow({
  item,
  me,
  partner,
  swipeOpen,
  onSwipeOpenChange,
  onToggle,
  onEdit,
  onDelete,
  readOnly,
}: {
  item: ListItem
  me: Person
  partner: Person | null
  swipeOpen: boolean
  onSwipeOpenChange: (open: boolean) => void
  onToggle: () => void
  onEdit: () => void
  onDelete: () => void
  readOnly: boolean
}) {
  const { t } = useTranslation()
  const { lang } = useFormat()
  const checked = item.checkedAt !== null
  const person = (id: string) => (id === me.id ? me : partner)
  const adder = person(item.addedBy)
  const checker = item.checkedBy ? person(item.checkedBy) : null
  const quantity = `${quantityText(item.quantity, lang)} ${t(unitKey(item.unit))}`

  // While a finger drags the row: where it started and how far it has moved.
  const drag = useRef<{ x: number; y: number; base: number; horizontal: boolean | null } | null>(
    null,
  )
  const moved = useRef(false)
  const [dragOffset, setDragOffset] = useState<number | null>(null)
  const offset = dragOffset ?? (swipeOpen ? -SWIPE_WIDTH : 0)

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (readOnly || (e.pointerType === 'mouse' && e.button !== 0)) return
    drag.current = { x: e.clientX, y: e.clientY, base: offset, horizontal: null }
    moved.current = false
  }
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    if (!d) return
    const dx = e.clientX - d.x
    const dy = e.clientY - d.y
    if (d.horizontal === null) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return
      d.horizontal = Math.abs(dx) > Math.abs(dy)
      if (!d.horizontal) {
        drag.current = null
        return
      }
      e.currentTarget.setPointerCapture?.(e.pointerId)
    }
    moved.current = true
    // A little give past the button, none to the right.
    const next = d.base + dx
    setDragOffset(Math.min(0, next < -SWIPE_WIDTH ? -SWIPE_WIDTH + (next + SWIPE_WIDTH) / 4 : next))
  }
  const onPointerEnd = () => {
    const d = drag.current
    drag.current = null
    if (!d?.horizontal || dragOffset === null) return
    onSwipeOpenChange(dragOffset < -SWIPE_OPEN_AT)
    setDragOffset(null)
  }

  return (
    <li
      data-testid="list-item"
      className={`group appear relative overflow-hidden ${checked ? 'min-h-[52px]' : 'min-h-14'}`}
    >
      <button
        type="button"
        aria-label={t('lists.deleteItemLabel', { name: item.name })}
        aria-hidden={!swipeOpen}
        tabIndex={swipeOpen ? 0 : -1}
        onClick={onDelete}
        className="press absolute inset-y-0 right-0 flex items-center justify-center gap-1.5 bg-due text-sm font-bold text-white"
        style={{ width: SWIPE_WIDTH }}
      >
        <Trash2 size={18} aria-hidden="true" />
        {t('lists.delete')}
      </button>
      <div
        data-testid="item-content"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onClickCapture={(e) => {
          // The click that ends a swipe does nothing; a tap on an open row only closes it.
          if (moved.current) {
            moved.current = false
          } else if (swipeOpen) {
            onSwipeOpenChange(false)
          } else {
            return
          }
          e.preventDefault()
          e.stopPropagation()
        }}
        className={[
          // Tapping the name lights up the whole row (a wide row doesn't shrink).
          'relative flex h-full touch-pan-y items-center gap-3 border-b border-line bg-card px-3.5 transition-colors duration-200 group-last:border-b-0 has-[[data-row-press]:active]:bg-[#fafafa]',
          checked ? 'min-h-[52px]' : 'min-h-14',
          dragOffset === null ? 'transition-transform duration-300 ease-[var(--ease-ios)]' : '',
        ].join(' ')}
        style={{ transform: offset ? `translateX(${offset}px)` : undefined }}
      >
        <button
          type="button"
          disabled={readOnly}
          aria-pressed={checked}
          aria-label={
            checked ? t('lists.untick', { name: item.name }) : t('lists.tick', { name: item.name })
          }
          onClick={onToggle}
          className="press -ml-2 flex size-11 shrink-0 items-center justify-center disabled:cursor-default"
        >
          <span
            className={[
              'flex size-[26px] items-center justify-center rounded-full border-2 transition-colors duration-200',
              checked ? 'border-brand bg-brand text-white' : 'border-[#a1a1aa] bg-card',
            ].join(' ')}
          >
            {checked && <Check size={15} strokeWidth={3.2} aria-hidden="true" />}
          </span>
        </button>
        <button
          type="button"
          disabled={readOnly}
          onClick={onEdit}
          data-row-press
          aria-label={`${t('lists.editItem')}: ${item.name}, ${quantity}`}
          className={[
            'flex min-w-0 flex-1 items-center gap-2 self-stretch text-left transition-colors duration-200 disabled:cursor-default',
            checked ? 'text-ink-muted' : 'text-ink',
          ].join(' ')}
        >
          <span
            className={`min-w-0 flex-1 truncate text-base ${checked ? 'line-through' : 'font-medium'}`}
          >
            {item.name}
          </span>
          {!checked && (
            <span className="shrink-0 rounded-lg bg-page px-2 py-1 text-[13px] font-semibold text-shared">
              {quantity}
            </span>
          )}
        </button>
        {checked ? (
          <span className="shrink-0 text-xs text-ink-muted">
            {item.checkedBy === me.id ? t('lists.you') : (checker?.name ?? '')}
          </span>
        ) : (
          <span
            role="img"
            aria-label={t('lists.addedByLabel', {
              context: genderOf(adder),
              name: adder?.name ?? '',
            })}
            className={`flex size-[22px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white ${PERSON_CLASSES[item.addedBy].solid}`}
          >
            {initialOf(adder?.name ?? item.addedBy)}
          </span>
        )}
      </div>
    </li>
  )
}
