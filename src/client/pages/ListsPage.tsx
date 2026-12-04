import { Skeleton } from '@heroui/react'
import { ListChecks, Plus } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import type { ListSummary } from '../../shared/schemas'
import { useAuth } from '../auth/context'
import { EmptyPage } from '../components/EmptyPage'
import { useLive, useLiveEvents } from '../live/context'
import { PageHeader } from '../components/PageHeader'
import { useApiData } from '../lib/useApiData'
import { DoneListCard } from '../lists/DoneListCard'
import { ListCard } from '../lists/ListCard'
import { ListFormSheet } from '../lists/ListFormSheet'
import { navigateWithDirection } from '../navigation'

/**
 * Seznami: the active lists, the most urgent first, "Nov seznam", and the finished lists
 * (Zaključeni) under them. Live while open.
 */
export function ListsPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { user, partner } = useAuth()
  const lists = useApiData<{ lists: ListSummary[] }>('/lists')
  const doneLists = useApiData<{ lists: ListSummary[] }>('/lists?status=done')
  const { presence } = useLive()
  // Any change on the other phone (a new list, a tick, a finished list) shows here at once.
  useLiveEvents(() => {
    lists.reload()
    doneLists.reload()
  })
  const [creating, setCreating] = useState(false)
  const active = lists.data?.lists
  const finished = doneLists.data?.lists ?? []

  if (!user) return null
  return (
    <>
      <PageHeader
        title={t('lists.title')}
        eyebrow={active ? t('lists.active', { count: active.length }) : undefined}
        action={
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="press flex h-11 shrink-0 items-center gap-1.5 rounded-full bg-brand pr-4 pl-3 text-[15px] font-bold text-white"
          >
            <Plus size={20} strokeWidth={2.4} aria-hidden="true" />
            {t('lists.new')}
          </button>
        }
      />

      {lists.error && !active ? (
        <div
          role="alert"
          className="appear flex flex-col items-center gap-3 rounded-[20px] bg-card px-6 py-8 text-center"
        >
          <p className="m-0 text-[15px] text-ink-muted">{t('lists.loadError')}</p>
          <button
            type="button"
            onClick={lists.reload}
            className="press h-11 rounded-2xl bg-brand px-5 text-[15px] font-bold text-white"
          >
            {t('receipts.retry')}
          </button>
        </div>
      ) : !active ? (
        <div aria-busy="true" className="flex flex-col gap-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-[112px] rounded-[20px]" />
          ))}
        </div>
      ) : active.length === 0 ? (
        finished.length === 0 ? (
          <EmptyPage icon={ListChecks} title={t('lists.emptyTitle')} body={t('lists.emptyBody')} />
        ) : (
          <p className="appear m-0 rounded-[20px] bg-card px-4 py-6 text-center text-[15px] text-ink-muted">
            {t('lists.noActive')}
          </p>
        )
      ) : (
        <ul
          aria-label={t('lists.listLabel')}
          className="appear m-0 flex list-none flex-col gap-3 p-0"
        >
          {active.map((list) => (
            <li key={list.id}>
              <ListCard
                list={list}
                me={user}
                partner={partner}
                partnerHere={!!partner && !!presence[list.id]?.includes(partner.id)}
              />
            </li>
          ))}
        </ul>
      )}

      {active && finished.length > 0 && (
        <section aria-labelledby="done-lists" className="appear flex flex-col gap-3 pt-2">
          <h2 id="done-lists" className="m-0 px-1 text-[15px] font-bold text-ink-muted">
            {t('lists.done.title')}
          </h2>
          <ul aria-label={t('lists.done.label')} className="m-0 flex list-none flex-col gap-2 p-0">
            {finished.map((list) => (
              <li key={list.id}>
                <DoneListCard list={list} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <ListFormSheet
        open={creating}
        onOpenChange={setCreating}
        onSaved={(list) => {
          setCreating(false)
          navigateWithDirection(navigate, `/lists/${encodeURIComponent(list.id)}`, 'forward')
        }}
      />
    </>
  )
}
