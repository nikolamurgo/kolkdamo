import { createContext, use } from 'react'
import type { AuthUser, LoginInput } from '../../shared/schemas'

export type AuthState =
  | { status: 'loading'; user: null }
  | { status: 'signedIn'; user: AuthUser }
  | { status: 'signedOut'; user: null }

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
