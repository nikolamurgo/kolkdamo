import { describe, expect, it } from 'vitest'
import {
  addDays,
  daysUntil,
  quantityStep,
  roundQuantity,
  sortListItems,
  stepQuantity,
} from '../src/shared/lists'

describe('stepQuantity', () => {
  it.each([
    [1, 'kos', 1, 2],
    [2, 'kos', -1, 1],
    [1, 'kos', -1, 1],
    [0.5, 'kg', 1, 1],
    [0.5, 'kg', -1, 1],
    [1.5, 'kg', -1, 1],
    [1.5, 'kg', 1, 2],
    [1, 'g', 1, 100],
    [250, 'g', 1, 300],
    [250, 'g', -1, 200],
    [100, 'g', -1, 100],
    [9999, 'kos', 1, 9999],
    [9950, 'g', 1, 9999],
  ] as const)('%d %s, step %d → %d', (quantity, unit, direction, expected) => {
    expect(stepQuantity(quantity, unit, direction)).toBe(expected)
  })

  it('steps grams in hundreds and everything else in ones', () => {
    expect(quantityStep('g')).toBe(100)
    for (const unit of ['kos', 'kg', 'l', 'pak.'] as const) expect(quantityStep(unit)).toBe(1)
  })
})

describe('roundQuantity', () => {
  it('keeps three decimals and hides float noise', () => {
    expect(roundQuantity(0.1 + 0.2)).toBe(0.3)
    expect(roundQuantity(0.1234)).toBe(0.123)
    expect(roundQuantity(0.0005)).toBe(0.001)
    expect(roundQuantity(2)).toBe(2)
  })
})

describe('dates', () => {
  it('counts days across months, years and the leap day', () => {
    expect(daysUntil('2026-12-03', '2026-12-03')).toBe(0)
    expect(daysUntil('2026-12-04', '2026-12-03')).toBe(1)
    expect(daysUntil('2026-12-02', '2026-12-03')).toBe(-1)
    expect(daysUntil('2027-01-01', '2026-12-31')).toBe(1)
    expect(daysUntil('2028-03-01', '2028-02-28')).toBe(2)
    // Daylight saving time changes nothing: dates are counted in UTC.
    expect(daysUntil('2026-03-30', '2026-03-28')).toBe(2)
  })

  it('adds days', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28')
    expect(addDays('2026-12-03', 730)).toBe('2028-12-02')
  })
})

describe('sortListItems', () => {
  const item = (id: string, position: number, checkedAt: string | null = null) => ({
    id,
    position,
    checkedAt,
  })

  it('puts the items to buy first in their order, then the latest tick first', () => {
    const sorted = sortListItems([
      item('c', 2, '2026-12-03T10:00:00.000Z'),
      item('a', 0),
      item('e', 4, '2026-12-03T10:05:00.000Z'),
      item('d', 3),
      item('b', 1, '2026-12-03T10:01:00.000Z'),
    ])
    expect(sorted.map((i) => i.id)).toEqual(['a', 'd', 'e', 'b', 'c'])
  })

  it('breaks a tie between two ticks at the same moment by position', () => {
    const at = '2026-12-03T10:00:00.000Z'
    expect(sortListItems([item('a', 0, at), item('b', 1, at)]).map((i) => i.id)).toEqual(['b', 'a'])
  })

  it('leaves the original array as it was', () => {
    const items = [item('b', 1), item('a', 0)]
    sortListItems(items)
    expect(items.map((i) => i.id)).toEqual(['b', 'a'])
  })
})
