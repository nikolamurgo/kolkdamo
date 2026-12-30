import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { SegmentPill } from '../components/SegmentPill'

/** The building blocks of the receipt forms: a manual expense and Pregled računa. */

export function FullScreenMessage({ message, onBack }: { message: string; onBack: () => void }) {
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

export function Card({ children, gap = 'gap-2' }: { children: ReactNode; gap?: string }) {
  return <section className={`flex flex-col rounded-[20px] bg-card p-4 ${gap}`}>{children}</section>
}

export function FieldError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} className="appear m-0 text-sm font-semibold text-due-text">
      {children}
    </p>
  )
}

export function Choice({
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
export function ChoiceOption({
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
