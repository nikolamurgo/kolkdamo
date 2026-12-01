import type { ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router'
import { useAuth } from './context'
import { Splash } from '../components/Splash'

/** Only for signed-in users; everyone else goes to /login and comes back afterwards. */
export function RequireAuth({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <Splash />
  if (status === 'signedOut') {
    const from = location.pathname + location.search
    return <Navigate to="/login" replace state={from === '/' ? undefined : { from }} />
  }
  return children
}

/** The login screen: a signed-in user is sent on to the app. */
export function GuestOnly({ children }: { children: ReactNode }) {
  const { status } = useAuth()
  const location = useLocation()
  if (status === 'loading') return <Splash />
  if (status === 'signedIn') {
    const from = (location.state as { from?: string } | null)?.from
    return <Navigate to={from?.startsWith('/') ? from : '/'} replace />
  }
  return children
}
