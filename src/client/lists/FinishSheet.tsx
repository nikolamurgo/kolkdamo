import { Drawer } from '@heroui/react'
import { ReceiptText } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ListDetail, Person } from '../../shared/schemas'
import { genderOf } from '../lib/people'

/** How many items not bought the sheet names before "in še n". */
const SHOWN_UNBOUGHT = 4

/**
 * "Zaključi nakup": how much was bought, which items were not (they are removed), and
 * finish with or without adding the receipt. Stays open with the error if it fails.
 */
export function FinishSheet({
  open,
  onOpenChange,
  list,
  me,
  onFinish,
  busy,
  error,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  list: ListDetail
  me: Person
  onFinish: (addReceipt: boolean) => void
  /** Finishing, or a tap on this phone is still being saved. */
  busy: boolean
  error: string | null
}) {
  const { t } = useTranslation()
  const unbought = list.items.filter((i) => i.checkedAt === null)
  const bought = list.items.length - unbought.length
  const hidden = unbought.length - SHOWN_UNBOUGHT

  return (
    <Drawer isOpen={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <Drawer.Backdrop isDismissable={!busy}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
            <Drawer.Handle />
            <Drawer.Header className="flex flex-col gap-1.5">
              <Drawer.Heading className="text-[22px] font-extrabold tracking-tight text-balance break-words">
                {t('lists.finishSheet.title', { title: list.title })}
              </Drawer.Heading>
              <p className="m-0 text-sm text-ink-muted">
                {list.items.length === 0
                  ? t('lists.finishSheet.empty')
                  : t('lists.finishSheet.bought', { done: bought, count: list.items.length })}
              </p>
            </Drawer.Header>
            <Drawer.Body className="flex flex-col gap-3">
              {unbought.length > 0 && (
                <div
                  data-testid="unbought"
                  className="flex flex-col gap-3 rounded-[18px] border border-[#e4e4e7] p-3.5"
                >
                  <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                    {unbought.slice(0, SHOWN_UNBOUGHT).map((item) => (
                      <li key={item.id} className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate text-[15px] font-semibold">
                          {item.name}
                        </span>
                        <span className="shrink-0 text-xs text-ink-muted">
                          {t('lists.finishSheet.notBought')}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {hidden > 0 && (
                    <span className="text-[13px] text-ink-muted">
                      {t('lists.finishSheet.more', { count: hidden })}
                    </span>
                  )}
                  <p className="m-0 text-[13px] font-semibold text-due-text">
                    {t('lists.finishSheet.warning', { context: genderOf(me) })}
                  </p>
                </div>
              )}
              {error && (
                <p role="alert" className="appear m-0 text-sm font-semibold text-due-text">
                  {error}
                </p>
              )}
            </Drawer.Body>
            <Drawer.Footer className="flex flex-col gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => onFinish(true)}
                className="press flex h-[54px] w-full items-center justify-center gap-2.5 rounded-2xl bg-brand text-base font-bold text-white disabled:opacity-50"
              >
                <ReceiptText size={20} aria-hidden="true" />
                {t('lists.finishSheet.withReceipt')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onFinish(false)}
                className="press h-12 w-full rounded-2xl bg-page text-base font-semibold text-ink disabled:opacity-50"
              >
                {t('lists.finishSheet.only')}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenChange(false)}
                className="press h-11 w-full rounded-2xl text-[15px] font-semibold text-brand disabled:opacity-50"
              >
                {t('lists.cancel')}
              </button>
            </Drawer.Footer>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  )
}
