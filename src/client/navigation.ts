import {
  ChartColumn,
  ListChecks,
  ReceiptEuro,
  SlidersHorizontal,
  type LucideIcon,
} from 'lucide-react'
import { addTransitionType, startTransition } from 'react'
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

/**
 * Navigates inside a React transition tagged with the direction, so the page
 * view transition can slide the right way. Falls back to a plain navigation
 * where the browser has no View Transitions support.
 */
export function navigateWithDirection(
  navigate: NavigateFunction,
  to: string,
  direction: NavDirection,
): void {
  startTransition(() => {
    addTransitionType(direction)
    void navigate(to)
  })
}
