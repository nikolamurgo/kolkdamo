import { ViewTransition } from 'react'
import { useLocation, useOutlet } from 'react-router'
import { TabBar } from './TabBar'

/**
 * Page frame: keeps content clear of the Dynamic Island (top) and the floating tab bar (bottom).
 * Switching tabs slides the new page in from the side of the tab that was tapped.
 * The direction comes from <html data-nav> (see navigation.ts).
 */
export function AppShell() {
  const { pathname } = useLocation()
  const outlet = useOutlet()

  return (
    <div className="min-h-dvh bg-page">
      <ViewTransition key={pathname} enter="page" exit="page" update="none" default="none">
        <main className="pt-safe px-safe pb-tabbar mx-auto flex w-full max-w-[480px] flex-col gap-4">
          {outlet}
        </main>
      </ViewTransition>
      <TabBar />
    </div>
  )
}
