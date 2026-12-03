import { eq } from 'drizzle-orm'
import { Hono } from 'hono'
import {
  DEFAULT_ITERATIONS,
  hashPassword,
  needsRehash,
  verifyPassword,
} from '../../shared/password'
import { loginSchema, type AuthUser } from '../../shared/schemas'
import { users } from '../db/schema'
import { apiError, type AppEnv } from '../http'
import { sessionInfo } from '../auth/people'
import { clearFailedLogins, isLoginBlocked, recordFailedLogin } from '../auth/rate-limit'
import {
  clearSessionCookie,
  createSession,
  deleteExpiredSessions,
  deleteSession,
  getSessionToken,
  setSessionCookie,
} from '../auth/session'

/**
 * Checked when the email is unknown, so that case costs the same time as a
 * wrong password and the two responses can't be told apart.
 */
const UNKNOWN_USER_HASH = `pbkdf2$${DEFAULT_ITERATIONS}$AmD78X7EQdJWnAo4mKRKOg==$NxLHDg6o5G0mRPvqPDBCo4KX1T/M6tnyqg7QEUimidg=`

export const auth = new Hono<AppEnv>()

auth.post('/login', async (c) => {
  const parsed = loginSchema.safeParse(await c.req.json().catch(() => null))
  if (!parsed.success) return apiError(c, 400, 'invalid_input')
  const { email, password } = parsed.data
  const db = c.var.db

  if (await isLoginBlocked(db, email)) return apiError(c, 429, 'too_many_attempts')

  const user = await db.query.users.findFirst({ where: eq(users.email, email) })
  const valid = await verifyPassword(password, user?.passwordHash ?? UNKNOWN_USER_HASH)
  if (!user || !valid) {
    await recordFailedLogin(db, email)
    return apiError(c, 401, 'invalid_credentials')
  }

  await clearFailedLogins(db, email)
  if (needsRehash(user.passwordHash)) {
    // Moves older hashes to the current iteration count, once, while we know the password.
    await db
      .update(users)
      .set({ passwordHash: await hashPassword(password) })
      .where(eq(users.id, user.id))
  }
  await deleteExpiredSessions(db)
  const token = await createSession(db, user.id, c.req.header('User-Agent') ?? null)
  setSessionCookie(c, token)
  const authUser: AuthUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    locale: user.locale,
    gender: user.gender,
    nameDative: user.nameDative,
  }
  return c.json(await sessionInfo(db, authUser))
})

auth.post('/logout', async (c) => {
  const token = getSessionToken(c)
  if (token) await deleteSession(c.var.db, token)
  clearSessionCookie(c)
  return c.body(null, 204)
})

auth.get('/me', async (c) => c.json(await sessionInfo(c.var.db, c.var.user)))
