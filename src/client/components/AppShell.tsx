import { Outlet } from 'react-router'
import { TabBar } from './TabBar'

/** Page frame: keeps content clear of the Dynamic Island (top) and the floating tab bar (bottom). */
export function AppShell() {
  return (
    <div className="min-h-dvh bg-page">
      <main className="pt-safe px-safe pb-tabbar mx-auto flex w-full max-w-[480px] flex-col gap-4">
        <Outlet />
      </main>
      <TabBar />
    </div>
  )
}
