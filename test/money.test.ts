import { describe, expect, it } from 'vitest'
import {
  attachDiscounts,
  balanceFor,
  canConfirmSettlement,
  formatEur,
  half,
  isOwner,
  netSettlement,
  otherUser,
  ownerTotals,
  owedByOther,
  parseAmount,
  personShares,
  splitReceipt,
  sumDifference,
  type OpenDebt,
  type Owner,
} from '../src/shared/money'
import type { UserId } from '../src/shared/users'

const item = (owner: Owner, priceCents: number) => ({ owner, priceCents })

describe('half (rounds half up)', () => {
  it.each([
    [0, 0],
    [1, 1],
    [2, 1],
    [3, 2],
    [1462, 731],
    [1463, 732],
    [99_999_999, 50_000_000],
  ])('half(%i) = %i', (input, expected) => {
    expect(half(input)).toBe(expected)
  })

  it.each([0.5, 12.34, Number.NaN, Infinity])('rejects %s', (value) => {
    expect(() => half(value)).toThrow(RangeError)
  })
})

describe('splitReceipt', () => {
  // [description, payer, items, expected {a, b, s, total, owed}]
  const cases: [string, UserId, { owner: Owner; priceCents: number }[], object][] = [
    [
      'spec example: payer A, b 3,48, shared 14,63',
      'A',
      [item('B', 348), item('S', 1463)],
      { a: 0, b: 348, s: 1463, total: 1811, owed: 1080 },
    ],
    [
      'same receipt, payer B',
      'B',
      [item('B', 348), item('S', 1463)],
      { a: 0, b: 348, s: 1463, total: 1811, owed: 732 },
    ],
    ['all A, payer A: nothing owed', 'A', [item('A', 500), item('A', 120)], { a: 620, owed: 0 }],
    ['all A, payer B: A owes everything', 'B', [item('A', 500), item('A', 120)], { owed: 620 }],
    ['all B, payer A: B owes everything', 'A', [item('B', 999)], { b: 999, owed: 999 }],
    ['all B, payer B: nothing owed', 'B', [item('B', 999)], { owed: 0 }],
    ['all S even, payer A', 'A', [item('S', 1000)], { s: 1000, owed: 500 }],
    ['all S odd, payer A: other pays the extra cent', 'A', [item('S', 1001)], { owed: 501 }],
    ['all S odd, payer B', 'B', [item('S', 1)], { owed: 1 }],
    [
      'mixed, payer A',
      'A',
      [item('A', 250), item('B', 199), item('S', 333), item('S', 100)],
      { a: 250, b: 199, s: 433, total: 882, owed: 199 + 217 },
    ],
    [
      'mixed, payer B',
      'B',
      [item('A', 250), item('B', 199), item('S', 333), item('S', 100)],
      { owed: 250 + 217 },
    ],
    ['a free item counts as 0', 'A', [item('S', 0), item('B', 50)], { total: 50, owed: 50 }],
    [
      'a standalone discount lowers the shared part',
      'A',
      [item('S', -100), item('S', 1101)],
      { s: 1001, owed: 501 },
    ],
  ]

  it.each(cases)('%s', (_name, payer, items, expected) => {
    const split = splitReceipt(payer, items)
    expect(split).toMatchObject(expected)
    expect(split.problems).toEqual([])
  })

  it('blocks a receipt whose items add up to 0', () => {
    expect(splitReceipt('A', [item('S', 0)]).problems).toEqual([{ kind: 'non_positive_total' }])
    expect(splitReceipt('A', []).problems).toEqual([{ kind: 'non_positive_total' }])
  })

  it('blocks a negative owner total', () => {
    const split = splitReceipt('A', [item('B', -50), item('S', 500)])
    expect(split.problems).toEqual([{ kind: 'negative_owner_total', owner: 'B' }])
  })

  it('rejects amounts that are not whole cents', () => {
    expect(() => splitReceipt('A', [item('S', 1.5)])).toThrow(RangeError)
  })

  it('rejects an unknown owner', () => {
    expect(() => ownerTotals([{ owner: 'N' as Owner, priceCents: 1 }])).toThrow(RangeError)
  })

  it('owedByOther matches the spec formula for many receipts', () => {
    for (let s = 0; s < 200; s++) {
      for (const payer of ['A', 'B'] as const) {
        const totals = { a: 17, b: 41, s }
        const otherOwn = payer === 'A' ? 41 : 17
        expect(owedByOther(payer, totals)).toBe(otherOwn + Math.floor((s + 1) / 2))
      }
    }
  })
})

describe('personShares (statistics)', () => {
  it.each([
    ['A', { a: 0, b: 348, s: 1463 }, { a: 731, b: 1080 }],
    ['B', { a: 0, b: 348, s: 1463 }, { a: 732, b: 348 + 731 }],
    ['A', { a: 100, b: 0, s: 0 }, { a: 100, b: 0 }],
    ['B', { a: 0, b: 0, s: 1 }, { a: 1, b: 0 }],
  ] as const)('payer %s, %o → %o', (payer, totals, expected) => {
    expect(personShares(payer, totals)).toEqual(expected)
  })

  it('always adds up to the total spent and matches the debt', () => {
    for (let s = 0; s < 300; s += 7) {
      for (const payer of ['A', 'B'] as const) {
        const totals = { a: 11, b: 23, s }
        const shares = personShares(payer, totals)
        expect(shares.a + shares.b).toBe(11 + 23 + s)
        const nonPayerShare = payer === 'A' ? shares.b : shares.a
        expect(nonPayerShare).toBe(owedByOther(payer, totals))
      }
    }
  })
})

describe('attachDiscounts', () => {
  it('lowers the closest preceding item', () => {
    const { items, problems } = attachDiscounts([
      { name: 'Mleko', priceCents: 119 },
      { name: 'Kruh', priceCents: 249 },
      { name: 'Lidl Plus', priceCents: -50 },
    ])
    expect(problems).toEqual([])
    expect(items).toEqual([
      { name: 'Mleko', quantityText: null, priceCents: 119, discountCents: 0, lines: [0] },
      { name: 'Kruh', quantityText: null, priceCents: 199, discountCents: 50, lines: [1, 2] },
    ])
  })

  it('adds up several discounts on one item', () => {
    const { items } = attachDiscounts([
      { name: 'Kava', quantityText: '2 × 4,99 €', priceCents: 998 },
      { name: 'Popust', priceCents: -200 },
      { name: 'Lidl Plus', priceCents: -100 },
    ])
    expect(items).toEqual([
      {
        name: 'Kava',
        quantityText: '2 × 4,99 €',
        priceCents: 698,
        discountCents: 300,
        lines: [0, 1, 2],
      },
    ])
  })

  it('allows a discount that makes the item free', () => {
    const { items, problems } = attachDiscounts([
      { name: 'Vrečka', priceCents: 15 },
      { name: 'Popust', priceCents: -15 },
    ])
    expect(problems).toEqual([])
    expect(items[0]).toMatchObject({ priceCents: 0, discountCents: 15 })
  })

  it('flags a discount bigger than its item and does not apply it', () => {
    const { items, problems } = attachDiscounts([
      { name: 'Jogurt', priceCents: 149 },
      { name: 'Lidl Plus', priceCents: -200 },
    ])
    expect(problems).toEqual([{ kind: 'discount_exceeds_item', line: 1, item: 0 }])
    expect(items).toEqual([
      { name: 'Jogurt', quantityText: null, priceCents: 149, discountCents: 0, lines: [0] },
    ])
  })

  it('flags only the discount that goes over', () => {
    const { items, problems } = attachDiscounts([
      { name: 'Sir', priceCents: 300 },
      { name: 'Popust', priceCents: -200 },
      { name: 'Popust', priceCents: -200 },
    ])
    expect(problems).toEqual([{ kind: 'discount_exceeds_item', line: 2, item: 0 }])
    expect(items[0]).toMatchObject({ priceCents: 100, discountCents: 200, lines: [0, 1] })
  })

  it('keeps a discount with no item before it as a shared item', () => {
    const { items, problems } = attachDiscounts([
      { name: 'Kupon', priceCents: -100 },
      { name: 'Jabolka', priceCents: 300 },
    ])
    expect(problems).toEqual([])
    expect(items).toEqual([
      {
        name: 'Kupon',
        quantityText: null,
        priceCents: -100,
        discountCents: 0,
        lines: [0],
        defaultOwner: 'S',
      },
      { name: 'Jabolka', quantityText: null, priceCents: 300, discountCents: 0, lines: [1] },
    ])
  })

  it('handles an empty receipt', () => {
    expect(attachDiscounts([])).toEqual({ items: [], problems: [] })
  })

  it('rejects prices that are not whole cents', () => {
    expect(() => attachDiscounts([{ name: 'x', priceCents: 0.1 }])).toThrow(RangeError)
  })
})

describe('balance and settle-up', () => {
  const r = (payer: UserId, owedCents: number): OpenDebt => ({ payer, owedCents })

  it.each([
    ['no open receipts', [], 'A', { amountCents: 0, direction: 'even' }],
    ['A paid, seen by A', [r('A', 1080)], 'A', { amountCents: 1080, direction: 'owed_to_me' }],
    ['A paid, seen by B', [r('A', 1080)], 'B', { amountCents: 1080, direction: 'i_owe' }],
    ['B paid, seen by A', [r('B', 732)], 'A', { amountCents: 732, direction: 'i_owe' }],
    [
      'nets across many receipts',
      [r('A', 1080), r('B', 732), r('A', 500), r('B', 2000)],
      'A',
      { amountCents: 1152, direction: 'i_owe' },
    ],
    ['cancels out exactly', [r('A', 500), r('B', 500)], 'B', { amountCents: 0, direction: 'even' }],
    ['a receipt with nothing owed', [r('A', 0)], 'A', { amountCents: 0, direction: 'even' }],
  ] as const)('%s', (_name, receipts, me, expected) => {
    expect(balanceFor(me, receipts)).toEqual(expected)
  })

  it('the two views are always opposite', () => {
    const receipts = Array.from({ length: 40 }, (_, i) => r(i % 3 ? 'A' : 'B', i * 37))
    const a = balanceFor('A', receipts)
    const b = balanceFor('B', receipts)
    expect(a.amountCents).toBe(b.amountCents)
    expect(a.direction === 'owed_to_me').toBe(b.direction === 'i_owe')
  })

  it('net settlement says who pays whom', () => {
    expect(netSettlement([r('A', 1080), r('B', 80)])).toEqual({
      from: 'B',
      to: 'A',
      amountCents: 1000,
    })
    expect(netSettlement([r('A', 80), r('B', 1080)])).toEqual({
      from: 'A',
      to: 'B',
      amountCents: 1000,
    })
    expect(netSettlement([r('A', 300), r('B', 300)])).toEqual({
      from: null,
      to: null,
      amountCents: 0,
    })
  })

  it('only the receiver may confirm, either person at 0 €', () => {
    const toA = netSettlement([r('A', 100)])
    expect(canConfirmSettlement(toA, 'A')).toBe(true)
    expect(canConfirmSettlement(toA, 'B')).toBe(false)
    const toB = netSettlement([r('B', 100)])
    expect(canConfirmSettlement(toB, 'B')).toBe(true)
    expect(canConfirmSettlement(toB, 'A')).toBe(false)
    const even = netSettlement([r('A', 100), r('B', 100)])
    expect(canConfirmSettlement(even, 'A')).toBe(true)
    expect(canConfirmSettlement(even, 'B')).toBe(true)
  })

  it('rejects negative or fractional amounts owed', () => {
    expect(() => netSettlement([r('A', -1)])).toThrow(RangeError)
    expect(() => balanceFor('A', [r('A', 1.5)])).toThrow(RangeError)
  })
})

describe('small helpers', () => {
  it('otherUser', () => {
    expect(otherUser('A')).toBe('B')
    expect(otherUser('B')).toBe('A')
  })

  it('isOwner', () => {
    expect(['A', 'B', 'S'].every(isOwner)).toBe(true)
    expect(['N', 'J', 's', '', null].some(isOwner)).toBe(false)
  })

  it('sumDifference', () => {
    expect(sumDifference(1811, 1811)).toBe(0)
    expect(sumDifference(1800, 1811)).toBe(-11)
    expect(sumDifference(1820, 1811)).toBe(9)
  })
})

describe('formatEur', () => {
  // Intl puts a no-break space between the number and the € sign.
  const plain = (s: string) => s.replace(/\u00a0/g, ' ')

  it.each([
    [1080, 'sl', '10,80 €'],
    [5, 'sl', '0,05 €'],
    [0, 'sl', '0,00 €'],
    // Slovenian groups thousands only from five digits on.
    [123456, 'sl', '1234,56 €'],
    [1234567, 'sl', '12.345,67 €'],
    [1080, 'en', '€10.80'],
    [123456, 'en', '€1,234.56'],
    [-2840, 'sl', '−28,40 €'],
  ] as const)('%i in %s → %s', (cents, locale, expected) => {
    expect(plain(formatEur(cents, locale))).toBe(expected)
  })

  it('rejects fractional cents', () => {
    expect(() => formatEur(10.5, 'sl')).toThrow(RangeError)
  })
})

describe('parseAmount', () => {
  it.each([
    ['12,40', 1240],
    ['12.40', 1240],
    ['12,4', 1240],
    ['12', 1200],
    ['12,', 1200],
    ['0,05', 5],
    ['0', 0],
    [' 1 234,50 ', 123450],
    ['12,40 €', 1240],
    ['100000', 10_000_000],
  ])('%j → %i', (input, cents) => {
    expect(parseAmount(input)).toBe(cents)
  })

  it.each(['', ',', ',50', '12,345', '-5', '1.234,50', 'abc', '12e3', '100000,01', '1000000'])(
    'rejects %j',
    (input) => {
      expect(parseAmount(input)).toBeNull()
    },
  )
})
