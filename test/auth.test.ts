import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { createUserSql } from '../scripts/lib/users'
import { hashPassword, verifyPassword } from '../src/shared/password'
import { api, createUser, login } from './helpers'

const A = { email: 'a@example.test', password: 'password-a' }

/** What login and /me return for account A: the user and the other person (no email). */
const SESSION_A = {
  user: {
    id: 'A',
    name: 'Ana',
    email: A.email,
    locale: 'sl',
    gender: 'm',
    nameDative: 'Ana (dat.)',
  },
  partner: { id: 'B', name: 'Bor', gender: 'f', nameDative: 'Bor (dat.)' },
}

const errorCode = async (res: Response) =>
  (await res.json<{ error: { code: string } }>()).error.code

const sessionRows = () =>
  env.DB.prepare('SELECT id_hash, user_id, expires_at FROM sessions').all<{
    id_hash: string
    user_id: string
    expires_at: string
  }>()

beforeEach(async () => {
  await createUser('A', A.email, A.password, 'Ana')
  await createUser('B', 'b@example.test', 'password-b', 'Bor')
})

describe('POST /api/auth/login', () => {
  it('signs in and sets a 30-minute HttpOnly session cookie', async () => {
    const res = await api('/auth/login', { method: 'POST', body: A })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(SESSION_A)
    const cookie = res.headers.get('Set-Cookie')!
    expect(cookie).toMatch(/^kd_session=[A-Za-z0-9_-]{43};/)
    expect(cookie).toContain('Max-Age=1800')
    expect(cookie).toContain('Path=/')
    expect(cookie).toContain('HttpOnly')
    expect(cookie).toContain('Secure')
    expect(cookie).toContain('SameSite=Lax')
  })

  it('stores only a hash of the session token', async () => {
    const cookie = await login(A.email, A.password)
    const token = cookie.split('=')[1]!
    const { results } = await sessionRows()
    expect(results).toHaveLength(1)
    expect(results[0]!.user_id).toBe('A')
    expect(results[0]!.id_hash).toMatch(/^[0-9a-f]{64}$/)
    expect(results[0]!.id_hash).not.toContain(token)
  })

  it('accepts the email in any case and with spaces around it', async () => {
    const res = await api('/auth/login', {
      method: 'POST',
      body: { email: '  A@Example.TEST ', password: A.password },
    })
    expect(res.status).toBe(200)
  })

  it('gives the same answer for a wrong password and an unknown email', async () => {
    const wrong = await api('/auth/login', {
      method: 'POST',
      body: { email: A.email, password: 'nope' },
    })
    const unknown = await api('/auth/login', {
      method: 'POST',
      body: { email: 'nobody@example.test', password: 'nope' },
    })
    expect(wrong.status).toBe(401)
    expect(unknown.status).toBe(401)
    expect(await wrong.json()).toEqual(await unknown.json())
    expect(wrong.headers.get('Set-Cookie')).toBeNull()
  })

  it.each([
    ['no body', undefined],
    ['missing password', { email: A.email }],
    ['empty password', { email: A.email, password: '' }],
    ['invalid email', { email: 'not-an-email', password: 'x' }],
    ['wrong types', { email: 1, password: true }],
  ])('rejects invalid input: %s', async (_, body) => {
    const res = await api('/auth/login', { method: 'POST', body })
    expect(res.status).toBe(400)
    expect(await errorCode(res)).toBe('invalid_input')
  })
})

describe('password hash upgrade', () => {
  const storedHash = async () =>
    (await env.DB.prepare("SELECT password_hash AS h FROM users WHERE id = 'B'").first<{
      h: string
    }>())!.h

  it('moves a 100k hash to 30k on the next successful login', async () => {
    await env.DB.prepare("DELETE FROM users WHERE id = 'B'").run()
    const old = await hashPassword('password-b', 100_000)
    await env.DB.prepare(
      createUserSql({
        id: 'B',
        name: 'Bor',
        email: 'b@example.test',
        passwordHash: old,
        gender: 'm',
        nameDative: 'Boru',
      }),
    ).run()

    expect(
      (
        await api('/auth/login', {
          method: 'POST',
          body: { email: 'b@example.test', password: 'password-b' },
        })
      ).status,
    ).toBe(200)
    const upgraded = await storedHash()
    expect(upgraded.startsWith('pbkdf2$30000$')).toBe(true)
    expect(await verifyPassword('password-b', upgraded)).toBe(true)

    await login('b@example.test', 'password-b')
    expect(await storedHash()).toBe(upgraded)
  })

  it('leaves the hash alone after a wrong password', async () => {
    await env.DB.prepare("DELETE FROM users WHERE id = 'B'").run()
    const old = await hashPassword('password-b', 100_000)
    await env.DB.prepare(
      createUserSql({
        id: 'B',
        name: 'Bor',
        email: 'b@example.test',
        passwordHash: old,
        gender: 'm',
        nameDative: 'Boru',
      }),
    ).run()
    await api('/auth/login', {
      method: 'POST',
      body: { email: 'b@example.test', password: 'wrong' },
    })
    expect(await storedHash()).toBe(old)
  })
})

describe('login rate limit', () => {
  const fail = () =>
    api('/auth/login', { method: 'POST', body: { email: A.email, password: 'wrong' } })

  it('blocks the 6th attempt after 5 failures, even with the right password', async () => {
    for (let i = 0; i < 5; i++) expect((await fail()).status).toBe(401)
    const blocked = await api('/auth/login', { method: 'POST', body: A })
    expect(blocked.status).toBe(429)
    expect(await errorCode(blocked)).toBe('too_many_attempts')
  })

  it('counts unknown emails too', async () => {
    const body = { email: 'nobody@example.test', password: 'x' }
    for (let i = 0; i < 5; i++) await api('/auth/login', { method: 'POST', body })
    expect((await api('/auth/login', { method: 'POST', body })).status).toBe(429)
  })

  it('counts each email separately', async () => {
    for (let i = 0; i < 5; i++) await fail()
    const other = await api('/auth/login', {
      method: 'POST',
      body: { email: 'b@example.test', password: 'password-b' },
    })
    expect(other.status).toBe(200)
  })

  it('lets the user in again once the failures are older than 15 minutes', async () => {
    const old = new Date(Date.now() - 16 * 60 * 1000).toISOString()
    for (let i = 0; i < 5; i++) {
      await env.DB.prepare('INSERT INTO login_attempts (email, at) VALUES (?, ?)')
        .bind(A.email, old)
        .run()
    }
    expect((await api('/auth/login', { method: 'POST', body: A })).status).toBe(200)
  })

  it('starts counting from zero after a successful login', async () => {
    for (let i = 0; i < 4; i++) await fail()
    expect((await api('/auth/login', { method: 'POST', body: A })).status).toBe(200)
    for (let i = 0; i < 4; i++) expect((await fail()).status).toBe(401)
    expect((await api('/auth/login', { method: 'POST', body: A })).status).toBe(200)
  })
})

describe('GET /api/auth/me and the session guard', () => {
  it('returns the signed-in user', async () => {
    const cookie = await login(A.email, A.password)
    const res = await api('/auth/me', { cookie })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual(SESSION_A)
  })

  it('returns each user their own account', async () => {
    const cookie = await login('b@example.test', 'password-b')
    const res = await api('/auth/me', { cookie })
    const body = await res.json<{ user: { id: string }; partner: { id: string } }>()
    expect(body.user.id).toBe('B')
    expect(body.partner.id).toBe('A')
  })

  it('works before the other account exists', async () => {
    await env.DB.prepare("DELETE FROM users WHERE id = 'B'").run()
    const cookie = await login(A.email, A.password)
    const res = await api('/auth/me', { cookie })
    expect((await res.json<{ partner: unknown }>()).partner).toBeNull()
  })

  it('requires a session', async () => {
    const res = await api('/auth/me')
    expect(res.status).toBe(401)
    expect(await errorCode(res)).toBe('unauthorized')
  })

  it('rejects an unknown token and clears the cookie', async () => {
    const res = await api('/auth/me', { cookie: 'kd_session=made-up-token' })
    expect(res.status).toBe(401)
    expect(res.headers.get('Set-Cookie')).toMatch(/kd_session=;.*Max-Age=0/)
  })

  it('rejects an expired session', async () => {
    const cookie = await login(A.email, A.password)
    await env.DB.prepare('UPDATE sessions SET expires_at = ?')
      .bind(new Date(Date.now() - 1000).toISOString())
      .run()
    expect((await api('/auth/me', { cookie })).status).toBe(401)
  })

  it('extends the session while it is used (sliding 30 minutes)', async () => {
    const cookie = await login(A.email, A.password)
    // A session last extended 10 minutes ago has 20 minutes left.
    const tenMinutesAgo = new Date(Date.now() + 20 * 60 * 1000).toISOString()
    await env.DB.prepare('UPDATE sessions SET expires_at = ?').bind(tenMinutesAgo).run()

    const res = await api('/auth/me', { cookie })
    expect(res.status).toBe(200)
    expect(res.headers.get('Set-Cookie')).toContain('Max-Age=1800')
    const left = Date.parse((await sessionRows()).results[0]!.expires_at) - Date.now()
    expect(left).toBeGreaterThan(29 * 60 * 1000)
  })

  it('does not rewrite a session that was just extended', async () => {
    const cookie = await login(A.email, A.password)
    const res = await api('/auth/me', { cookie })
    expect(res.status).toBe(200)
    expect(res.headers.get('Set-Cookie')).toBeNull()
  })

  it('protects every other API path, and 404s only after sign-in', async () => {
    expect((await api('/does-not-exist')).status).toBe(401)
    const cookie = await login(A.email, A.password)
    const res = await api('/does-not-exist', { cookie })
    expect(res.status).toBe(404)
    expect(await errorCode(res)).toBe('not_found')
  })
})

describe('POST /api/auth/logout', () => {
  it('ends the session and clears the cookie', async () => {
    const cookie = await login(A.email, A.password)
    const res = await api('/auth/logout', { method: 'POST', cookie })
    expect(res.status).toBe(204)
    expect(res.headers.get('Set-Cookie')).toMatch(/kd_session=;.*Max-Age=0/)
    expect((await sessionRows()).results).toHaveLength(0)
    expect((await api('/auth/me', { cookie })).status).toBe(401)
  })

  it('only ends the current device session', async () => {
    const phone = await login(A.email, A.password)
    const laptop = await login(A.email, A.password)
    await api('/auth/logout', { method: 'POST', cookie: phone })
    expect((await api('/auth/me', { cookie: laptop })).status).toBe(200)
  })

  it('works without a session', async () => {
    expect((await api('/auth/logout', { method: 'POST' })).status).toBe(204)
  })
})

describe('CSRF origin check', () => {
  it.each([
    ['missing', null],
    ['another site', 'https://evil.example'],
    ['http instead of https', 'http://kolkdamo.test'],
  ])('rejects a state-changing request whose Origin is %s', async (_, origin) => {
    const res = await api('/auth/login', { method: 'POST', body: A, origin })
    expect(res.status).toBe(403)
    expect(await errorCode(res)).toBe('forbidden_origin')
    expect(res.headers.get('Set-Cookie')).toBeNull()
  })

  it('also guards logout', async () => {
    const cookie = await login(A.email, A.password)
    const res = await api('/auth/logout', {
      method: 'POST',
      cookie,
      origin: 'https://evil.example',
    })
    expect(res.status).toBe(403)
    expect((await api('/auth/me', { cookie })).status).toBe(200)
  })

  it('allows reads without an Origin header', async () => {
    const cookie = await login(A.email, A.password)
    expect((await api('/auth/me', { cookie, origin: null })).status).toBe(200)
  })
})
