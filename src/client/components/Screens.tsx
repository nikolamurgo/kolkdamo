import { ViewTransition } from 'react'
import { useLocation, useOutlet } from 'react-router'
import { screenKeyFor } from '../navigation'

/**
 * Wraps every screen, so opening a receipt or a form slides like switching tabs does
 * (the tabs themselves slide inside AppShell). The direction comes from <html data-nav>.
 */
export function Screens() {
  const { pathname } = useLocation()
  const outlet = useOutlet()
  return (
    <ViewTransition
      key={screenKeyFor(pathname)}
      enter="page"
      exit="page"
      update="none"
      default="none"
    >
      <div data-screen>{outlet}</div>
    </ViewTransition>
  )
}
