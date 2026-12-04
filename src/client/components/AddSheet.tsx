import { Chip, Drawer } from '@heroui/react'
import { Camera, Image, PencilLine, Plus, type LucideIcon } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router'
import { navigateWithDirection } from '../navigation'

type Option = {
  icon: LucideIcon
  titleKey: string
  hintKey: string
  primary?: boolean
  /** Where the option leads; options without one are not built yet. */
  to?: string
}

const OPTIONS: Option[] = [
  { icon: Camera, titleKey: 'add.photo', hintKey: 'add.photoHint', primary: true },
  { icon: Image, titleKey: 'add.attach', hintKey: 'add.attachHint' },
  {
    icon: PencilLine,
    titleKey: 'add.manual',
    hintKey: 'add.manualHint',
    to: '/receipts/new/manual',
  },
]

/**
 * The round "+" button and the bottom sheet with the three ways to add a receipt.
 * Options whose feature isn't built yet are disabled with a "Kmalu" chip.
 */
export function AddSheet() {
  const { t } = useTranslation()
  return (
    <Drawer>
      <Drawer.Trigger
        aria-label={t('add.button')}
        className="press pointer-events-auto flex size-16 shrink-0 items-center justify-center rounded-full border border-white/35 bg-brand text-white shadow-[0_10px_30px_rgb(24_24_27_/_0.14)] outline-none data-focus-visible:ring-2 data-focus-visible:ring-ink data-focus-visible:ring-offset-2"
      >
        <Plus size={28} strokeWidth={2.4} aria-hidden="true" />
      </Drawer.Trigger>
      <AddOptions />
    </Drawer>
  )
}

/** The same sheet, opened from a finished list: the receipt is added for that list. */
export function AddReceiptSheet({
  open,
  onOpenChange,
  listId,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  listId: string
}) {
  return (
    <Drawer isOpen={open} onOpenChange={onOpenChange}>
      <AddOptions listId={listId} />
    </Drawer>
  )
}

function AddOptions({ listId }: { listId?: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const withList = (to: string) => (listId ? `${to}?list=${encodeURIComponent(listId)}` : to)

  return (
    <Drawer.Backdrop>
      <Drawer.Content placement="bottom">
        <Drawer.Dialog className="pb-[calc(env(safe-area-inset-bottom,0px)+20px)]">
          {({ close }) => (
            <>
              <Drawer.Handle />
              <Drawer.Header>
                <Drawer.Heading className="text-[22px] font-extrabold tracking-tight">
                  {t('add.title')}
                </Drawer.Heading>
              </Drawer.Header>
              <Drawer.Body className="flex flex-col gap-2">
                {OPTIONS.map(({ icon: Icon, titleKey, hintKey, primary, to }) => (
                  <button
                    key={titleKey}
                    type="button"
                    disabled={!to}
                    onClick={() => {
                      if (!to) return
                      close()
                      navigateWithDirection(navigate, withList(to), 'forward')
                    }}
                    className="press flex w-full items-center gap-3.5 rounded-[18px] bg-page p-3.5 text-left text-ink disabled:cursor-not-allowed"
                  >
                    <span
                      className={[
                        'flex size-12 shrink-0 items-center justify-center rounded-[14px]',
                        primary ? 'bg-brand text-white' : 'bg-brand-tint text-brand',
                      ].join(' ')}
                    >
                      <Icon size={24} aria-hidden="true" />
                    </span>
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="text-[17px] font-bold">{t(titleKey)}</span>
                      <span className="text-sm text-ink-muted">{t(hintKey)}</span>
                    </span>
                    {!to && (
                      <Chip size="sm" variant="soft">
                        {t('add.soon')}
                      </Chip>
                    )}
                  </button>
                ))}
              </Drawer.Body>
              <Drawer.Footer>
                <button
                  type="button"
                  onClick={close}
                  className="press h-[50px] w-full rounded-2xl text-base font-bold text-brand"
                >
                  {t('add.cancel')}
                </button>
              </Drawer.Footer>
            </>
          )}
        </Drawer.Dialog>
      </Drawer.Content>
    </Drawer.Backdrop>
  )
}
