import {
  ChartColumn,
  ListChecks,
  ReceiptEuro,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { startTransition } from 'react'
import type { NavigateFunction } from 'react-router'

export type Tab = { to: string; labelKey: string; icon: LucideIcon; end?: boolean }

export const TABS: Tab[] = [
  { to: '/', labelKey: 'nav.receipts', icon: ReceiptEuro, end: true },
  { to: '/lists', labelKey: 'nav.lists', icon: ListChecks },
  { to: '/stats', labelKey: 'nav.stats', icon: ChartColumn },
  { to: '/settings', labelKey: 'nav.settings', icon: SlidersHorizontal },
]

/** Index of the tab that owns a path, or -1 (e.g. the not-found page). */
export function tabIndexFor(pathname: string): number {
  return TABS.findIndex((tab) =>
    tab.end ? pathname === tab.to : pathname === tab.to || pathname.startsWith(`${tab.to}/`),
  )
}

export type NavDirection = 'forward' | 'back'

/** Moving to a tab further right slides forward; further left slides back. */
export function directionBetween(fromIndex: number, toIndex: number): NavDirection {
  return toIndex >= fromIndex ? 'forward' : 'back'
}

let clearDirection: ReturnType<typeof setTimeout> | undefined

/**
 * Sets which way the next screen change slides (see the page transitions in styles.css).
 * It is cleared shortly after, so a later redirect cross-fades instead.
 */
export function setNavDirection(direction: NavDirection): void {
  const root = document.documentElement
  root.dataset.nav = direction
  clearTimeout(clearDirection)
  clearDirection = setTimeout(() => delete root.dataset.nav, 1000)
}

/** Navigates with a slide in the given direction. */
export function navigateWithDirection(
  navigate: NavigateFunction,
  to: string,
  direction: NavDirection,
  options?: { replace?: boolean },
): void {
  setNavDirection(direction)
  startTransition(() => {
    void navigate(to, options)
  })
}

/**
 * One step back in history, sliding back. React renders a history step (popstate) at once
 * and skips its own view transitions for it, so this one runs the transition itself: the
 * screen wrapper gets a name for the snapshot, then the step happens inside it.
 */
export function goBack(navigate: NavigateFunction): void {
  setNavDirection('back')
  const root = document.documentElement
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false
  if (typeof document.startViewTransition !== 'function' || reduced) {
    void navigate(-1)
    return
  }
  root.dataset.vt = 'manual'
  const transition = document.startViewTransition(
    () =>
      new Promise<void>((resolve) => {
        // The new screen is on the page right after the history step has been handled.
        const done = () => setTimeout(resolve, 0)
        window.addEventListener('popstate', done, { once: true })
        setTimeout(resolve, 500)
        void navigate(-1)
      }),
  )
  void transition.finished.finally(() => delete root.dataset.vt)
}

/** Screens outside the tabs (forms, a receipt, a list) are full-screen and change as a whole. */
export function screenKeyFor(pathname: string): string {
  return pathname === '/login' ||
    pathname.startsWith('/receipts/') ||
    pathname.startsWith('/lists/')
    ? pathname
    : 'tabs'
}
