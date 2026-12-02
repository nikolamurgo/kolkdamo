import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { LoginInput, SessionInfo } from '../../shared/schemas'
import { api, ApiError, onUnauthorized } from '../lib/api'
import { AuthContext, type AuthState } from './context'

const SIGNED_OUT: AuthState = { status: 'signedOut', user: null, partner: null }

/** Asks the server who is signed in and returns how the state should change. */
async function checkSession(): Promise<(previous: AuthState) => AuthState> {
  try {
    const { user, partner } = await api<SessionInfo>('/auth/me')
    return () => ({ status: 'signedIn', user, partner })
  } catch (error) {
    // Offline: keep what we knew (a signed-in user keeps using the app shell).
    if (error instanceof ApiError && error.code === 'network') {
      return (previous) => (previous.status === 'loading' ? SIGNED_OUT : previous)
    }
    return () => SIGNED_OUT
  }
}

/**
 * Knows who is signed in. Checks again whenever the app comes back to the
 * foreground, so a session that ran out (30 minutes) shows the login screen.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AuthState>({ status: 'loading', user: null, partner: null })

  useEffect(() => {
    let active = true
    const check = () =>
      void checkSession().then((update) => {
        if (active) setState(update)
      })
    check()
    const onVisible = () => {
      if (document.visibilityState === 'visible') check()
    }
    document.addEventListener('visibilitychange', onVisible)
    const stop = onUnauthorized(() => setState(SIGNED_OUT))
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
      stop()
    }
  }, [])

  const login = useCallback(async (input: LoginInput) => {
    const { user, partner } = await api<SessionInfo>('/auth/login', {
      method: 'POST',
      body: input,
    })
    setState({ status: 'signedIn', user, partner })
  }, [])

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' })
    } finally {
      setState(SIGNED_OUT)
    }
  }, [])

  const value = useMemo(() => ({ ...state, login, logout }), [state, login, logout])
  return <AuthContext value={value}>{children}</AuthContext>
}
