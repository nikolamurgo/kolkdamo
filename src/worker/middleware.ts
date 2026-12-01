import { createMiddleware } from 'hono/factory'
import { getDb } from './db'
import { apiError, type AppEnv } from './http'
import { clearSessionCookie, getSessionToken, readSession, setSessionCookie } from './auth/session'

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

/** Paths under /api that work without a session. */
const PUBLIC_PATHS = new Set(['/api/health', '/api/auth/login', '/api/auth/logout'])

export const withDb = createMiddleware<AppEnv>(async (c, next) => {
  c.set('db', getDb(c.env.DB))
  await next()
})

/** CSRF protection: every state-changing request must come from the app's own origin. */
export const sameOrigin = createMiddleware<AppEnv>(async (c, next) => {
  if (!SAFE_METHODS.has(c.req.method)) {
    const origin = c.req.header('Origin')
    if (!origin || origin !== new URL(c.req.url).origin) {
      return apiError(c, 403, 'forbidden_origin')
    }
  }
  await next()
})

/** Requires a valid session cookie, except on the public paths. Extends the session as it goes. */
export const requireAuth = createMiddleware<AppEnv>(async (c, next) => {
  if (PUBLIC_PATHS.has(c.req.path)) return next()

  const token = getSessionToken(c)
  const session = token ? await readSession(c.var.db, token) : null
  if (!session) {
    if (token) clearSessionCookie(c)
    return apiError(c, 401, 'unauthorized')
  }
  if (session.renewed) setSessionCookie(c, token!)
  c.set('user', session.user)
  await next()
})
