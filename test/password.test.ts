import { describe, expect, it } from 'vitest'
import {
  DEFAULT_ITERATIONS,
  hashPassword,
  needsRehash,
  parseHash,
  verifyPassword,
} from '../src/shared/password'

describe('password hashing (in the Workers runtime)', () => {
  it('stores pbkdf2$iterations$salt$hash with 30k iterations by default', async () => {
    const stored = await hashPassword('correct horse')
    expect(stored).toMatch(/^pbkdf2\$30000\$[A-Za-z0-9+/]{22}==\$[A-Za-z0-9+/]{43}=$/)
    expect(parseHash(stored)?.iterations).toBe(DEFAULT_ITERATIONS)
  })

  it('verifies the right password and rejects a wrong one', async () => {
    const stored = await hashPassword('correct horse')
    expect(await verifyPassword('correct horse', stored)).toBe(true)
    expect(await verifyPassword('correct horsE', stored)).toBe(false)
    expect(await verifyPassword('', stored)).toBe(false)
  })

  it('uses a new random salt every time', async () => {
    const [a, b] = await Promise.all([hashPassword('same'), hashPassword('same')])
    expect(a).not.toBe(b)
    expect(await verifyPassword('same', a)).toBe(true)
    expect(await verifyPassword('same', b)).toBe(true)
  })

  it('still verifies older 100k hashes and marks them for an upgrade', async () => {
    const old = await hashPassword('legacy', 100_000)
    expect(await verifyPassword('legacy', old)).toBe(true)
    expect(needsRehash(old)).toBe(true)
    expect(needsRehash(await hashPassword('current'))).toBe(false)
    expect(needsRehash('garbage')).toBe(false)
  })

  it('keeps working with a lower stored iteration count', async () => {
    const stored = await hashPassword('tuned', 50_000)
    expect(stored.startsWith('pbkdf2$50000$')).toBe(true)
    expect(await verifyPassword('tuned', stored)).toBe(true)
  })

  it('treats differently composed accents as the same password', async () => {
    const stored = await hashPassword('Šumnik čé')
    expect(await verifyPassword('Šumnik čé', stored)).toBe(true)
  })

  it.each([
    '',
    'plain-text-password',
    'bcrypt$10$abc$def',
    'pbkdf2$abc$AAAAAAAAAAAAAAAAAAAAAA==$AAAA',
    'pbkdf2$200000$AAAAAAAAAAAAAAAAAAAAAA==$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    'pbkdf2$1000$not*base64$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
    'pbkdf2$1000$AAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=',
  ])('rejects a malformed stored hash: %s', async (stored) => {
    expect(await verifyPassword('anything', stored)).toBe(false)
  })
})
