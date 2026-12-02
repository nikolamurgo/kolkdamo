import { createContext, use } from 'react'
import type { AuthUser, LoginInput, Person } from '../../shared/schemas'

export type AuthState =
  | { status: 'loading'; user: null; partner: null }
  /** `partner` is the other person; null only before their account exists. */
  | { status: 'signedIn'; user: AuthUser; partner: Person | null }
  | { status: 'signedOut'; user: null; partner: null }

export type AuthContextValue = AuthState & {
  login: (input: LoginInput) => Promise<void>
  logout: () => Promise<void>
}

export const AuthContext = createContext<AuthContextValue | null>(null)

export function useAuth(): AuthContextValue {
  const value = use(AuthContext)
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>')
  return value
}
