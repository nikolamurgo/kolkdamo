import { env, exports } from 'cloudflare:workers'
import { createUserSql } from '../scripts/lib/users'
import { hashPassword } from '../src/shared/password'
import type { UserId } from '../src/shared/users'

export const ORIGIN = 'https://kolkdamo.test'

/** Creates an account. A low iteration count keeps tests fast; verify reads it from the hash. */
export async function createUser(id: UserId, email: string, password: string, name = `Test ${id}`) {
  const passwordHash = await hashPassword(password, 1_000)
  await env.DB.prepare(
    createUserSql({
      id,
      name,
      email,
      passwordHash,
      gender: id === 'A' ? 'm' : 'f',
      nameDative: `${name} (dat.)`,
    }),
  ).run()
}

/** Calls the API like the app does: same origin, JSON body, optional session cookie. */
export function api(
  path: string,
  init: {
    method?: string
    body?: unknown
    cookie?: string
    origin?: string | null
    headers?: Record<string, string>
  } = {},
) {
  const headers = new Headers(init.headers)
  if (init.body !== undefined) headers.set('Content-Type', 'application/json')
  if (init.cookie) headers.set('Cookie', init.cookie)
  if (init.origin !== null) headers.set('Origin', init.origin ?? ORIGIN)
  return exports.default.fetch(`${ORIGIN}/api${path}`, {
    method: init.method ?? 'GET',
    headers,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  })
}

/** The `name=value` part of the session cookie a response sets, for the next request. */
export function sessionCookie(res: Response): string {
  const header = res.headers.get('Set-Cookie') ?? ''
  const match = header.match(/kd_session=([^;]*)/)
  if (!match) throw new Error(`No session cookie in: ${header}`)
  return `kd_session=${match[1]}`
}

export async function login(email: string, password: string) {
  const res = await api('/auth/login', { method: 'POST', body: { email, password } })
  if (res.status !== 200) throw new Error(`Login failed with ${res.status}`)
  return sessionCookie(res)
}
