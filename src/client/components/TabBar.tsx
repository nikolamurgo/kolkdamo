import { useLayoutEffect, useRef, type MouseEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, useLocation, useNavigate } from 'react-router'
import { directionBetween, navigateWithDirection, tabIndexFor, TABS } from '../navigation'
import { AddSheet } from './AddSheet'

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
}

/**
 * Floating "liquid glass" tab bar. A single pill slides to the active tab and
 * briefly stretches while it travels, like the iOS tab bar.
 */
export function TabBar() {
  const { t } = useTranslation()
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const activeIndex = tabIndexFor(pathname)
  const blobRef = useRef<HTMLSpanElement>(null)
  const previousIndex = useRef(activeIndex)

  // Stretch the pill while it moves (the slide itself is a CSS transition). A layout effect,
  // because passive effects are deferred until the page view transition has finished.
  useLayoutEffect(() => {
    const from = previousIndex.current
    previousIndex.current = activeIndex
    const blob = blobRef.current
    if (!blob || from === activeIndex || from < 0 || activeIndex < 0) return
    if (prefersReducedMotion() || typeof blob.animate !== 'function') return
    blob.animate(
      [
        { transform: 'scale(1, 1)' },
        { transform: 'scale(1.22, 0.9)', offset: 0.35 },
        { transform: 'scale(0.97, 1.03)', offset: 0.75 },
        { transform: 'scale(1, 1)' },
      ],
      { duration: 460, easing: 'cubic-bezier(0.32, 0.72, 0, 1)' },
    )
  }, [activeIndex])

  const onTabClick = (event: MouseEvent<HTMLAnchorElement>, to: string, index: number) => {
    // Let the browser handle new-tab / modified clicks normally.
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    if (index === activeIndex) return
    navigateWithDirection(navigate, to, directionBetween(activeIndex, index))
  }

  return (
    <div className="tabbar bottom-tabbar px-safe pointer-events-none fixed inset-x-0 z-40 mx-auto flex w-full max-w-[480px] items-center gap-2.5">
      <nav
        aria-label={t('nav.label')}
        className="glass pointer-events-auto relative grid h-16 flex-1 grid-cols-4 rounded-full p-[5px]"
      >
        {activeIndex >= 0 && (
          <span
            aria-hidden="true"
            data-testid="tab-indicator"
            data-index={activeIndex}
            className="tab-indicator absolute top-[5px] bottom-[5px] left-[5px] w-[calc((100%-10px)/4)]"
            style={{ transform: `translateX(${activeIndex * 100}%)` }}
          >
            <span ref={blobRef} className="block size-full rounded-full bg-ink/[0.07]" />
          </span>
        )}
        {TABS.map(({ to, labelKey, icon: Icon, end }, index) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={(event) => onTabClick(event, to, index)}
            className={({ isActive }) =>
              [
                'tab-item relative z-10 flex flex-col items-center justify-center gap-0.5 rounded-full text-[11px] no-underline',
                'outline-none focus-visible:ring-2 focus-visible:ring-brand',
                isActive ? 'font-bold text-brand' : 'font-semibold text-shared',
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
