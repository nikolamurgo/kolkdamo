import { Skeleton } from '@heroui/react'
import { ChevronLeft, ChevronRight, CircleCheck, PencilLine, ReceiptText } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router'
import { sortListItems } from '../../shared/lists'
import type { ListDetail, ListItem } from '../../shared/schemas'
import { useAuth } from '../auth/context'
import { AddReceiptSheet } from '../components/AddSheet'
import { Message } from '../components/Message'
import { api, ApiError } from '../lib/api'
import { dayOf, useFormat } from '../lib/format'
import { useApiData } from '../lib/useApiData'
import { useBack } from '../lib/useBack'
import { useLive, useLiveEvents } from '../live/context'
import { AddItemBar } from '../lists/AddItemBar'
import { DuePill } from '../lists/DuePill'
import { FinishSheet } from '../lists/FinishSheet'
import { ItemRow } from '../lists/ItemRow'
import { ItemSheet, type ItemChanges } from '../lists/ItemSheet'
import { ListFormSheet } from '../lists/ListFormSheet'
import { LivePill } from '../lists/LivePill'
import { navigateWithDirection, setNavDirection } from '../navigation'
import { ConfirmSheet } from '../receipts/ConfirmSheet'

type Sheet = 'edit' | 'delete' | 'finish' | 'receipt' | null

/** A change shown before the server confirmed it; `ticket` orders the changes of one item. */
type Pending = { itemId: string; ticket: number; change: (items: ListItem[]) => ListItem[] }

let nextTempId = 1

/**
 * Seznam: tick items, add, edit and delete them. Every change shows at once and is
 * then saved; if saving fails, the list is loaded again and the error is shown.
 * Changes from the other phone arrive live and are shown under this phone's own
 * unsaved ones, so a reload never undoes a tap that is still being saved.
 * Zaključi finishes the shopping; a finished list shows what was bought and its receipt.
 */
export function ListPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { shortDate } = useFormat()
  const { id = '' } = useParams()
  const { user, partner } = useAuth()
  const path = `/lists/${encodeURIComponent(id)}`
  const detail = useApiData<{ list: ListDetail }>(path)
  const back = useBack('/lists')
  const live = useLive()
  useLiveEvents((event) => {
    if (event.type === 'resync' || event.listId === id) detail.reload()
  })

  // The server's list (with answers to this phone's saves applied as they come)…
  const [server, setServer] = useState<ListDetail>()
  const [synced, setSynced] = useState(detail.data)
  if (detail.data !== synced) {
    setSynced(detail.data)
    if (detail.data) setServer(detail.data.list)
  }
  // …and this phone's changes that are still being saved, shown on top of it.
  const [pending, setPending] = useState<Pending[]>([])
  const list = server && {
    ...server,
    items: sortListItems(pending.reduce((items, p) => p.change(items), server.items)),
  }

  const [error, setError] = useState<string | null>(null)
  const [swipeOpenId, setSwipeOpenId] = useState<string | null>(null)
  const [editing, setEditing] = useState<ListItem | null>(null)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const [finishing, setFinishing] = useState(false)
  const [finishError, setFinishError] = useState<string | null>(null)
  // The latest request per item: an older answer that arrives late doesn't undo a newer tap.
  const latest = useRef(new Map<string, number>())

  if (!user) return null
  // Also when the list was on screen: the other person may have deleted it.
  const notFound = detail.error?.status === 404
  const readOnly = list?.status !== 'active' || notFound
  const done = list?.status === 'done' && !notFound
  const together = !!partner && !!live.presence[id]?.includes(partner.id)

  const messageFor = (caught: unknown) => {
    const code = caught instanceof ApiError ? caught.code : 'internal'
    const known = ['list_done', 'forbidden', 'not_found', 'network'].includes(code)
    return t(`lists.errors.${known ? code : 'internal'}`)
  }

  /**
   * Shows `optimistic` now, then saves. The answer replaces the item in the server's
   * list (an empty answer, from a delete, removes it) unless a newer tap came meanwhile.
   */
  const save = (
    itemId: string,
    optimistic: (items: ListItem[]) => ListItem[],
    request: () => Promise<{ item: ListItem } | undefined>,
  ) => {
    setError(null)
    const ticket = (latest.current.get(itemId) ?? 0) + 1
    latest.current.set(itemId, ticket)
    setPending((current) => [...current, { itemId, ticket, change: optimistic }])
    request().then(
      (answer) => {
        setPending((current) => current.filter((p) => p.itemId !== itemId || p.ticket > ticket))
        if (latest.current.get(itemId) !== ticket) return
        setServer((current) => {
          if (!current) return current
          // Deleted on the other phone while this save was on its way: it stays gone.
          const known = current.items.some((i) => i.id === itemId)
          if (answer && !known && !itemId.startsWith('new-')) return current
          // A new item gets its real id; drop a copy a reload may already have brought.
          const savedId = answer?.item.id ?? itemId
          const others = current.items.filter((i) => i.id !== savedId && i.id !== itemId)
          return { ...current, items: answer ? [...others, answer.item] : others }
        })
      },
      (caught: unknown) => {
        setPending((current) => current.filter((p) => p.itemId !== itemId))
        setError(messageFor(caught))
        detail.reload()
      },
    )
  }

  const itemPath = (itemId: string) => `${path}/items/${encodeURIComponent(itemId)}`

  const toggle = (item: ListItem) => {
    const checked = item.checkedAt === null
    save(
      item.id,
      (items) =>
        items.map((i) =>
          i.id === item.id
            ? {
                ...i,
                checkedAt: checked ? new Date().toISOString() : null,
                checkedBy: checked ? user.id : null,
              }
            : i,
        ),
      () => api(itemPath(item.id), { method: 'PATCH', body: { checked } }),
    )
  }

  const add = (changes: ItemChanges) => {
    const tempId = `new-${nextTempId++}`
    const position = Math.max(-1, ...(list?.items.map((i) => i.position) ?? [])) + 1
    const temp: ListItem = {
      id: tempId,
      ...changes,
      addedBy: user.id,
      checkedBy: null,
      checkedAt: null,
      position,
      createdAt: new Date().toISOString(),
    }
    save(
      tempId,
      (items) => [...items, temp],
      () => api(`${path}/items`, { method: 'POST', body: changes }),
    )
  }

  const edit = (item: ListItem, changes: ItemChanges) => {
    setEditing(null)
    save(
      item.id,
      (items) => items.map((i) => (i.id === item.id ? { ...i, ...changes } : i)),
      () => api(itemPath(item.id), { method: 'PATCH', body: changes }),
    )
  }

  const remove = (item: ListItem) => {
    setEditing(null)
    setSwipeOpenId(null)
    save(
      item.id,
      (items) => items.filter((i) => i.id !== item.id),
      () => api(itemPath(item.id), { method: 'DELETE' }),
    )
  }

  const deleteList = async () => {
    setDeleting(true)
    setDeleteError(null)
    try {
      await api(path, { method: 'DELETE' })
      setSheet(null)
      navigateWithDirection(navigate, '/lists', 'back', { replace: true })
    } catch (caught) {
      setDeleteError(messageFor(caught))
    } finally {
      setDeleting(false)
    }
  }

  /** Items not bought are removed; with `addReceipt` the + sheet opens for this list. */
  const finish = async (addReceipt: boolean) => {
    setFinishing(true)
    setFinishError(null)
    try {
      const answer = await api<{ list: ListDetail }>(`${path}/finish`, { method: 'POST' })
      setPending([])
      setServer(answer.list)
      if (addReceipt) {
        setSheet('receipt')
      } else {
        setSheet(null)
        back()
      }
    } catch (caught) {
      setFinishError(messageFor(caught))
      // Finished on the other phone meanwhile: the reload shows it.
      detail.reload()
    } finally {
      setFinishing(false)
    }
  }

  const toBuy = list?.items.filter((i) => i.checkedAt === null) ?? []
  const inBasket = list?.items.filter((i) => i.checkedAt !== null) ?? []
  // Items not saved yet can't be ticked or edited until the server has them.
  const row = (item: ListItem) => (
    <ItemRow
      key={`${item.id}-${item.checkedAt === null}`}
      item={item}
      me={user}
      partner={partner}
      readOnly={readOnly || item.id.startsWith('new-')}
      swipeOpen={swipeOpenId === item.id}
      onSwipeOpenChange={(open) => setSwipeOpenId(open ? item.id : null)}
      onToggle={() => toggle(item)}
      onEdit={() => setEditing(item)}
      onDelete={() => remove(item)}
    />
  )

  return (
    <div className="min-h-dvh bg-page">
      <div
        className={`pt-safe px-safe mx-auto flex w-full max-w-[480px] flex-col gap-3.5 ${readOnly ? 'pb-[calc(env(safe-area-inset-bottom,0px)+24px)]' : 'pb-[calc(env(safe-area-inset-bottom,0px)+96px)]'}`}
      >
        <header className="flex items-center justify-between gap-2">
          <button
            type="button"
            aria-label={t('lists.back')}
            onClick={back}
            className="press flex size-11 items-center justify-center rounded-full bg-card text-ink"
          >
            <ChevronLeft size={22} aria-hidden="true" />
          </button>
          {list && !readOnly && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label={t('lists.edit')}
                onClick={() => setSheet('edit')}
                className="press flex size-11 items-center justify-center rounded-full bg-card text-ink"
              >
                <PencilLine size={20} aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setFinishError(null)
                  setSheet('finish')
                }}
                className="press flex h-11 items-center rounded-full bg-card px-4 text-[15px] font-bold text-brand"
              >
                {t('lists.finish')}
              </button>
            </div>
          )}
        </header>

        {notFound ? (
          <Message title={t('lists.notFoundTitle')} body={t('lists.notFoundBody')}>
            <button
              type="button"
              onClick={() => navigateWithDirection(navigate, '/lists', 'back', { replace: true })}
              className="press h-11 rounded-2xl bg-brand px-5 text-[15px] font-bold text-white"
            >
              {t('lists.toLists')}
            </button>
          </Message>
        ) : detail.error && !list ? (
          <Message body={t('lists.loadOneError')}>
            <button
              type="button"
              onClick={detail.reload}
              className="press h-11 rounded-2xl bg-brand px-5 text-[15px] font-bold text-white"
            >
              {t('receipts.retry')}
            </button>
          </Message>
        ) : !list ? (
          <div aria-busy="true" className="flex flex-col gap-3.5">
            <Skeleton className="h-9 w-48 rounded-lg" />
            <Skeleton className="h-[230px] rounded-[20px]" />
          </div>
        ) : (
          <div className="appear flex flex-col gap-3.5">
            <div className="flex flex-col gap-2">
              <h1 className="m-0 text-[30px] leading-[1.1] font-extrabold tracking-tight text-balance break-words">
                {list.title}
              </h1>
              <div aria-live="polite" className="flex flex-wrap items-center gap-2 empty:hidden">
                {list.dueDate && !done && <DuePill dueDate={list.dueDate} withDate />}
                {!readOnly && (
                  <LivePill status={live.status} together={together} me={user} partner={partner} />
                )}
              </div>
            </div>

            {readOnly && error && (
              <p role="alert" className="appear m-0 text-sm font-semibold text-due-text">
                {error}
              </p>
            )}
            {done && (
              <section
                data-testid="done-panel"
                className="flex flex-col gap-3 rounded-[20px] bg-card p-4"
              >
                <span className="flex items-center gap-2 text-[15px] font-bold text-brand">
                  <CircleCheck size={18} aria-hidden="true" />
                  {t('lists.done.finishedOn', {
                    date: list.finishedAt ? shortDate(dayOf(list.finishedAt)) : '',
                  })}
                </span>
                {list.receiptId ? (
                  <Link
                    to={`/receipts/${encodeURIComponent(list.receiptId)}`}
                    onClick={() => setNavDirection('forward')}
                    className="press flex h-[52px] items-center gap-3 rounded-2xl bg-page px-4 text-ink no-underline"
                  >
                    <ReceiptText size={20} className="shrink-0 text-brand" aria-hidden="true" />
                    <span className="min-w-0 flex-1 truncate text-[15px] font-semibold">
                      {t('lists.done.receiptAdded')}
                    </span>
                    <span className="shrink-0 text-[15px] font-bold text-brand">
                      {t('lists.done.openReceipt')}
                    </span>
                    <ChevronRight size={18} className="shrink-0 text-brand" aria-hidden="true" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    onClick={() => setSheet('receipt')}
                    className="press flex h-[52px] items-center justify-center gap-2.5 rounded-2xl bg-brand text-base font-bold text-white"
                  >
                    <ReceiptText size={20} aria-hidden="true" />
                    {t('lists.done.addReceipt')}
                  </button>
                )}
              </section>
            )}

            {done && list.items.length === 0 ? (
              <p className="appear m-0 rounded-[20px] bg-card px-4 py-6 text-center text-[15px] text-ink-muted">
                {t('lists.done.nothingBought')}
              </p>
            ) : done ? null : list.items.length === 0 ? (
              <p className="appear m-0 rounded-[20px] bg-card px-4 py-6 text-center text-[15px] text-ink-muted">
                {t('lists.emptyItems')}
              </p>
            ) : toBuy.length === 0 ? (
              <p className="appear m-0 rounded-[20px] bg-card px-4 py-6 text-center text-[15px] font-semibold text-brand">
                {t('lists.allBought')}
              </p>
            ) : (
              <ul
                aria-label={t('lists.toBuy')}
                className="m-0 flex list-none flex-col overflow-hidden rounded-[20px] bg-card p-0"
              >
                {toBuy.map(row)}
              </ul>
            )}

            {inBasket.length > 0 && (
              <>
                <h2 className="m-0 px-1 pt-0.5 text-[15px] font-bold text-ink-muted">
                  {done
                    ? t('lists.done.bought', { count: inBasket.length })
                    : t('lists.inBasket', { count: inBasket.length })}
                </h2>
                <ul
                  aria-label={t('lists.basketLabel')}
                  className="m-0 flex list-none flex-col overflow-hidden rounded-[20px] bg-card p-0"
                >
                  {inBasket.map(row)}
                </ul>
              </>
            )}
          </div>
        )}
      </div>

      {list && !readOnly && <AddItemBar onAdd={add} message={error} />}

      {list && (
        <>
          <ItemSheet
            item={editing}
            onOpenChange={(open) => !open && setEditing(null)}
            onSave={edit}
            onDelete={remove}
          />
          <ListFormSheet
            open={sheet === 'edit'}
            onOpenChange={(open) => setSheet(open ? 'edit' : null)}
            list={list}
            onSaved={(saved) => {
              setServer(
                (current) => current && { ...current, title: saved.title, dueDate: saved.dueDate },
              )
              setSheet(null)
            }}
            onDelete={
              list.createdBy === user.id
                ? () => {
                    setDeleteError(null)
                    setSheet('delete')
                  }
                : undefined
            }
          />
          <ConfirmSheet
            open={sheet === 'delete'}
            onOpenChange={(open) => setSheet(open ? 'delete' : null)}
            danger
            title={t('lists.deleteTitle')}
            confirmLabel={t('lists.deleteYes')}
            onConfirm={() => void deleteList()}
            busy={deleting}
            error={deleteError}
          >
            {t('lists.deleteBody', { title: list.title })}
          </ConfirmSheet>
          <FinishSheet
            open={sheet === 'finish' && !readOnly}
            onOpenChange={(open) => setSheet(open ? 'finish' : null)}
            list={list}
            me={user}
            onFinish={(addReceipt) => void finish(addReceipt)}
            busy={finishing || pending.length > 0}
            error={finishError}
          />
          <AddReceiptSheet
            open={sheet === 'receipt' && done && !list.receiptId}
            onOpenChange={(open) => setSheet(open ? 'receipt' : null)}
            listId={list.id}
          />
        </>
      )}
    </div>
  )
}
