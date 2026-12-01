import { describe, expect, it } from 'vitest'
import { isIsoDate, todayIso } from '../src/shared/dates'

describe('todayIso', () => {
  it('uses the Ljubljana calendar day, not UTC', () => {
    // 23:30 UTC on 30 Nov is already 1 Dec in Ljubljana (UTC+1 in winter).
    expect(todayIso(new Date('2026-11-30T23:30:00Z'))).toBe('2026-12-01')
    expect(todayIso(new Date('2026-11-30T22:59:00Z'))).toBe('2026-11-30')
    // Summer time is UTC+2.
    expect(todayIso(new Date('2026-07-14T22:30:00Z'))).toBe('2026-07-15')
  })
})

describe('isIsoDate', () => {
  it.each(['2026-12-01', '2024-02-29', '2000-01-01'])('accepts %s', (date) => {
    expect(isIsoDate(date)).toBe(true)
  })

  it.each(['2026-02-30', '2025-02-29', '2026-13-01', '2026-1-1', '01.12.2026', '2026-12-01T00:00'])(
    'rejects %s',
    (date) => {
      expect(isIsoDate(date)).toBe(false)
    },
  )
})
