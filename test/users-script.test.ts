import { describe, expect, it } from 'vitest'
import { checkPassword, literal, parseEmail, parseName, parseUserId } from '../scripts/lib/users'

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
