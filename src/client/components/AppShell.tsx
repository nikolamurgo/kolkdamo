import { ViewTransition } from 'react'
import { useLocation, useOutlet } from 'react-router'
import { TabBar } from './TabBar'

/**
 * Page frame: keeps content clear of the Dynamic Island (top) and the floating tab bar (bottom).
 * Switching tabs slides the new page in from the side of the tab that was tapped.
 */
export function AppShell() {
  const { pathname } = useLocation()
  const outlet = useOutlet()

  return (
    <div className="min-h-dvh bg-page">
      <ViewTransition
        key={pathname}
        enter={{ forward: 'page-in-forward', back: 'page-in-back', default: 'none' }}
        exit={{ forward: 'page-out-forward', back: 'page-out-back', default: 'none' }}
        default="none"
      >
        <main className="pt-safe px-safe pb-tabbar mx-auto flex w-full max-w-[480px] flex-col gap-4">
          {outlet}
        </main>
      </ViewTransition>
      <TabBar />
    </div>
  )
}
