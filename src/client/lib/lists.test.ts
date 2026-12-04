import { describe, expect, it } from 'vitest'
import { dueInfo, parseQuantity, quantityText, unitKey, weekdayShortDate } from './lists'

describe('parseQuantity', () => {
  it.each([
    ['1', 1],
    ['0,5', 0.5],
    ['0.5', 0.5],
    ['1,25', 1.25],
    [' 2 ', 2],
    ['9999', 9999],
    ['0,001', 0.001],
    ['3,', 3],
    ['007', 7],
  ])('reads %j as %d', (text, value) => {
    expect(parseQuantity(text)).toBe(value)
  })

  it.each(['', '0', '0,0', '-1', 'abc', '10000', '1,2345', '1.000,5', ',5', '1e3', '½'])(
    'refuses %j',
    (text) => {
      expect(parseQuantity(text)).toBeNull()
    },
  )
})

describe('formatting', () => {
  it('writes amounts the way they are typed', () => {
    expect(quantityText(0.5, 'sl')).toBe('0,5')
    expect(quantityText(0.5, 'en')).toBe('0.5')
    expect(quantityText(1500, 'sl')).toBe('1500')
    expect(quantityText(2, 'sl')).toBe('2')
    expect(quantityText(0.125, 'sl')).toBe('0,125')
  })

  it('writes a short weekday with the date', () => {
    expect(weekdayShortDate('2026-12-02', 'sl')).toBe('sre, 2. 12.')
    expect(weekdayShortDate('2026-12-02', 'en')).toBe('Wed 2 Dec')
  })

  it('maps units to keys without dots', () => {
    expect(unitKey('pak.')).toBe('units.pak')
    expect(unitKey('kg')).toBe('units.kg')
  })
})

describe('dueInfo', () => {
  it.each([
    ['2026-12-01', -2, true],
    ['2026-12-02', -1, true],
    ['2026-12-03', 0, true],
    ['2026-12-04', 1, true],
    ['2026-12-05', 2, false],
  ])('%s from 3 Dec is %d days away (urgent: %s)', (date, days, urgent) => {
    expect(dueInfo(date, '2026-12-03')).toEqual({ days, urgent })
  })
})
