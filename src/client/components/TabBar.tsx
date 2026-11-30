import {
  ChartColumn,
  ListChecks,
  ReceiptEuro,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router'
import { AddSheet } from './AddSheet'

type Tab = { to: string; labelKey: string; icon: LucideIcon; end?: boolean }

const TABS: Tab[] = [
  { to: '/', labelKey: 'nav.receipts', icon: ReceiptEuro, end: true },
  { to: '/lists', labelKey: 'nav.lists', icon: ListChecks },
  { to: '/stats', labelKey: 'nav.stats', icon: ChartColumn },
  { to: '/settings', labelKey: 'nav.settings', icon: SlidersHorizontal },
]

/** Floating "liquid glass" tab bar with the round add button next to it. */
export function TabBar() {
  const { t } = useTranslation()

  return (
    <div className="bottom-tabbar px-safe pointer-events-none fixed inset-x-0 z-40 mx-auto flex w-full max-w-[480px] items-center gap-2.5">
      <nav
        aria-label={t('nav.label')}
        className="glass pointer-events-auto grid h-16 flex-1 grid-cols-4 gap-0.5 rounded-full p-[5px]"
      >
        {TABS.map(({ to, labelKey, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              [
                'flex flex-col items-center justify-center gap-0.5 rounded-full text-[11px] no-underline transition-colors',
                'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand',
                isActive ? 'bg-ink/[0.07] font-bold text-brand' : 'font-semibold text-shared',
              ].join(' ')
            }
          >
            {({ isActive }) => (
              <>
                <Icon size={22} strokeWidth={isActive ? 2.2 : 2} aria-hidden="true" />
                <span>{t(labelKey)}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
      <AddSheet />
    </div>
  )
}
