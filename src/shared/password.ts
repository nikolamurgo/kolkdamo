/**
 * Password hashing with PBKDF2-SHA256 (Web Crypto), used by both the Worker and
 * the account scripts, so a hash written by a script always verifies in the app.
 *
 * Stored format: pbkdf2$<iterations>$<salt_b64>$<hash_b64>
 */

/**
 * Iterations for new hashes. Measured on Cloudflare (Session 4): 100k cost about
 * 23 ms CPU per login, over the free plan's 10 ms; 30k fits with headroom.
 */
export const DEFAULT_ITERATIONS = 30_000
/** The most Workers' Web Crypto allows; older hashes up to this still verify. */
export const MAX_ITERATIONS = 100_000
export const MIN_PASSWORD_LENGTH = 8

type Bytes = Uint8Array<ArrayBuffer>

const SALT_BYTES = 16
const HASH_BITS = 256

export async function hashPassword(
  password: string,
  iterations: number = DEFAULT_ITERATIONS,
): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  const hash = await derive(password, salt, iterations)
  return ['pbkdf2', iterations, toBase64(salt), toBase64(hash)].join('$')
}

/** Returns false for a wrong password and for anything that is not a valid stored hash. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parseHash(stored)
  if (!parsed) return false
  const hash = await derive(password, parsed.salt, parsed.iterations)
  return constantTimeEqual(hash, parsed.hash)
}

/** True when a valid hash uses another iteration count than new hashes do. */
export function needsRehash(stored: string): boolean {
  const parsed = parseHash(stored)
  return parsed !== null && parsed.iterations !== DEFAULT_ITERATIONS
}

export function parseHash(stored: string): { iterations: number; salt: Bytes; hash: Bytes } | null {
  const parts = stored.split('$')
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return null
  const iterations = Number(parts[1])
  if (!Number.isInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    return null
  }
  try {
    const salt = fromBase64(parts[2]!)
    const hash = fromBase64(parts[3]!)
    if (salt.length !== SALT_BYTES || hash.length !== HASH_BITS / 8) return null
    return { iterations, salt, hash }
  } catch {
    return null
  }
}

async function derive(password: string, salt: Bytes, iterations: number): Promise<Bytes> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    key,
    HASH_BITS,
  )
  return new Uint8Array(bits)
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!
  return diff === 0
}

function toBase64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromBase64(value: string): Bytes {
  return Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
}
