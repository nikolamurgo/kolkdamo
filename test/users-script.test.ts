import { env } from 'cloudflare:workers'
import { describe, expect, it } from 'vitest'
import {
  checkPassword,
  literal,
  parseDative,
  parseEmail,
  parseGender,
  parseName,
  parseUserId,
  setGrammarSql,
} from '../scripts/lib/users'
import { createUser } from './helpers'

describe('account script input checks', () => {
  it('accepts the ids A and B in any case and nothing else', () => {
    expect(parseUserId('A')).toBe('A')
    expect(parseUserId(' b ')).toBe('B')
    for (const bad of [undefined, '', 'C', 'AB', 'N']) expect(() => parseUserId(bad)).toThrow()
  })

  it('lowercases and trims emails and rejects invalid ones', () => {
    expect(parseEmail('  Someone@Example.TEST ')).toBe('someone@example.test')
    for (const bad of [undefined, '', 'nope', 'a@b', "o'x@example.test", 'a b@example.test']) {
      expect(() => parseEmail(bad)).toThrow()
    }
  })

  it('requires a name of 1–40 characters', () => {
    expect(parseName(' Ana ')).toBe('Ana')
    expect(() => parseName('   ')).toThrow()
    expect(() => parseName('x'.repeat(41))).toThrow()
  })

  it('requires matching passwords of at least 8 characters', () => {
    expect(() => checkPassword('12345678', '12345678')).not.toThrow()
    expect(() => checkPassword('12345678', '12345679')).toThrow(/do not match/)
    expect(() => checkPassword('1234567', '1234567')).toThrow(/at least 8/)
  })

  it('escapes quotes in SQL literals', () => {
    expect(literal("it's")).toBe("'it''s'")
  })
})

describe('word forms for Slovenian texts', () => {
  it('accepts m or f in any case', () => {
    expect(parseGender('M')).toBe('m')
    expect(parseGender(' f ')).toBe('f')
    for (const bad of [undefined, '', 'x', 'male']) expect(() => parseGender(bad)).toThrow()
  })

  it('requires a dative of 1–40 characters', () => {
    expect(parseDative(' Ani ')).toBe('Ani')
    expect(() => parseDative('')).toThrow()
    expect(() => parseDative('x'.repeat(41))).toThrow()
  })

  it('sets gender and dative for one account only', async () => {
    await createUser('A', 'a@example.test', 'password', 'Ana')
    await createUser('B', 'b@example.test', 'password', 'Bor')
    await env.DB.prepare(setGrammarSql('B', 'm', "Bor'u")).run()
    const { results } = await env.DB.prepare(
      'SELECT id, gender, name_dative FROM users ORDER BY id',
    ).all()
    expect(results).toEqual([
      { id: 'A', gender: 'm', name_dative: 'Ana (dat.)' },
      { id: 'B', gender: 'm', name_dative: "Bor'u" },
    ])
  })

  it('rejects an unknown gender in the database', async () => {
    await createUser('A', 'a@example.test', 'password')
    await expect(
      env.DB.prepare("UPDATE users SET gender = 'x' WHERE id = 'A'").run(),
    ).rejects.toThrow(/CHECK constraint failed/)
  })
})
