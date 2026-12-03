import { Drawer } from '@heroui/react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

/**
 * A bottom sheet that asks before something that can't be undone
 * (settling or deleting a receipt). Stays open with the error if it fails.
 */
export function ConfirmSheet({
  open,
  onOpenChange,
  title,
  children,
  confirmLabel,
  onConfirm,
  busy,
  error,
  danger = false,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  children: ReactNode
  confirmLabel: string
  onConfirm: () => void
  busy: boolean
  error: string | null
  danger?: boolean
}) {
  const { t } = useTranslation()
  return (
    <Drawer isOpen={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <Drawer.Backdrop isDismissable={!busy}>
        <Drawer.Content placement="bottom">
          <Drawer.Dialog className="pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
            <Drawer.Handle />
            <Drawer.Header>
              <Drawer.Heading className="text-[22px] font-extrabold tracking-tight text-balance">
                {title}
              </Drawer.Heading>
            </Drawer.Header>
            <Drawer.Body className="flex flex-col gap-3">
              <div className="m-0 text-[15px] text-ink-muted">{children}</div>
              {error && (
                <p role="alert" className="appear m-0 text-sm font-semibold text-due-text">
                  {error}
                </p>
              )}
            </Drawer.Body>
            <Drawer.Footer className="flex flex-col gap-1">
              <button
                type="button"
                disabled={busy}
                onClick={onConfirm}
                className={[
                  'press h-[54px] w-full rounded-2xl text-[17px] font-bold text-white disabled:opacity-50',
                  danger ? 'bg-due' : 'bg-brand',
                ].join(' ')}
              >
                {confirmLabel}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => onOpenChange(false)}
                className="press h-[50px] w-full rounded-2xl text-base font-bold text-brand disabled:opacity-50"
              >
                {t('detail.cancel')}
              </button>
            </Drawer.Footer>
          </Drawer.Dialog>
        </Drawer.Content>
      </Drawer.Backdrop>
    </Drawer>
  )
}
