import { Drawer } from '@heroui/react'
import { Trash2, X } from 'lucide-react'
import { useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { ListSummary } from '../../shared/schemas'
import { api, ApiError } from '../lib/api'
import { inputClass } from '../lib/fields'
import { DateField } from '../receipts/DateField'

/**
 * Nov seznam / Uredi seznam: a name and an optional due date (today or later). Editing
 * offers "Izbriši seznam" to the person who made the list.
 */
export function ListFormSheet({
  open,
  onOpenChange,
  list,
  onSaved,
  onDelete,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The list being edited; leave out to create one. */
  list?: ListSummary
  onSaved: (list: ListSummary) => void
  /** Shown only when given (the creator editing their list). */
  onDelete?: () => void
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  // A fresh form every time the sheet opens.
  const [formKey, setFormKey] = useState(0)
  const [wasOpen, setWasOpen] = useState(open)
  if (open !== wasOpen) {
    setWasOpen(open)
    if (open) setFormKey((k) => k + 1)
  }

  return (
    <Drawer isOpen={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <Drawer.Backdrop isDismissable={!busy}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
            <Drawer.Handle />
            <Drawer.Header>
              <Drawer.Heading className="text-[22px] font-extrabold tracking-tight">
                {list ? t('lists.edit') : t('lists.new')}
              </Drawer.Heading>
            </Drawer.Header>
            <ListForm
              key={formKey}
              list={list}
              busy={busy}
              setBusy={setBusy}
              onCancel={() => onOpenChange(false)}
              onSaved={onSaved}
              onDelete={onDelete}
            />
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  )
}

function ListForm({
  list,
  busy,
  setBusy,
  onCancel,
  onSaved,
  onDelete,
}: {
  list?: ListSummary
  busy: boolean
  setBusy: (busy: boolean) => void
  onCancel: () => void
  onSaved: (list: ListSummary) => void
  onDelete?: () => void
}) {
  const { t } = useTranslation()
  const ids = useId()
  const [title, setTitle] = useState(list?.title ?? '')
  const [dueDate, setDueDate] = useState<string | null>(list?.dueDate ?? null)
  const [showErrors, setShowErrors] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const titleValid = title.trim().length > 0

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy) return
    if (!titleValid) {
      setShowErrors(true)
      return
    }
    // Nothing changed: nothing to send.
    if (list && title.trim() === list.title && dueDate === list.dueDate) {
      onSaved(list)
      return
    }
    setBusy(true)
    setError(null)
    try {
      const saved = list
        ? await api<{ list: ListSummary }>(`/lists/${encodeURIComponent(list.id)}`, {
            method: 'PATCH',
            body: {
              ...(title.trim() !== list.title && { title: title.trim() }),
              ...(dueDate !== list.dueDate && { dueDate }),
            },
          })
        : await api<{ list: ListSummary }>('/lists', {
            method: 'POST',
            body: { title: title.trim(), dueDate },
          })
      onSaved(saved.list)
    } catch (caught) {
      const code = caught instanceof ApiError ? caught.code : 'internal'
      const known = ['list_done', 'forbidden', 'not_found', 'network'].includes(code)
      setError(t(`lists.errors.${known ? code : 'internal'}`))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={(e) => void submit(e)} noValidate className="contents">
      <Drawer.Body className="flex flex-col gap-3.5">
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${ids}-title`} className="text-sm font-bold text-shared">
            {t('lists.titleLabel')}
          </label>
          <input
            id={`${ids}-title`}
            autoComplete="off"
            maxLength={60}
            placeholder={t('lists.titlePlaceholder')}
            value={title}
            disabled={busy}
            onChange={(e) => setTitle(e.target.value)}
            aria-invalid={showErrors && !titleValid}
            aria-describedby={showErrors && !titleValid ? `${ids}-title-error` : undefined}
            className={inputClass(showErrors && !titleValid)}
          />
          {showErrors && !titleValid && (
            <p id={`${ids}-title-error`} className="appear m-0 text-sm font-semibold text-due-text">
              {t('lists.errors.title')}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <span id={`${ids}-due-label`} className="text-sm font-bold text-shared">
            {t('lists.due')}
          </span>
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <DateField
                id={`${ids}-due`}
                kind="due"
                value={dueDate}
                onChange={setDueDate}
                placeholder={t('lists.noDue')}
              />
            </div>
            {dueDate !== null && (
              <button
                type="button"
                aria-label={t('lists.removeDue')}
                disabled={busy}
                onClick={() => setDueDate(null)}
                className="press appear flex size-12 shrink-0 items-center justify-center rounded-[14px] bg-page text-ink-muted"
              >
                <X size={20} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        {error && (
          <p role="alert" className="appear m-0 text-sm font-semibold text-due-text">
            {error}
          </p>
        )}
      </Drawer.Body>
      <Drawer.Footer className="flex flex-col gap-1">
        <button
          type="submit"
          disabled={busy}
          className="press h-[54px] w-full rounded-2xl bg-brand text-[17px] font-bold text-white disabled:opacity-50"
        >
          {busy ? t('lists.saving') : list ? t('lists.save') : t('lists.create')}
        </button>
        {onDelete && (
          <button
            type="button"
            disabled={busy}
            onClick={onDelete}
            className="press flex h-[50px] w-full items-center justify-center gap-2 rounded-2xl text-base font-bold text-due-text disabled:opacity-50"
          >
            <Trash2 size={18} aria-hidden="true" />
            {t('lists.deleteList')}
          </button>
        )}
        <button
          type="button"
          disabled={busy}
          onClick={onCancel}
          className="press h-[50px] w-full rounded-2xl text-base font-bold text-brand disabled:opacity-50"
        >
          {t('lists.cancel')}
        </button>
      </Drawer.Footer>
    </form>
  )
}
