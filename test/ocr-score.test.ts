import { describe, expect, it } from 'vitest'
import { scoreDraft, similarity, type ExpectedReceipt } from '../scripts/lib/ocr-score'
import type { ReceiptDraft } from '../src/shared/receipt-draft'

const EXPECTED: ExpectedReceipt = {
  photo: 'a.jpg',
  store: ['Easy Beer', 'Podjetje'],
  date: '2026-12-21',
  totalCents: 600,
  items: [
    { name: 'MLADA ŠPINAČA', priceCents: 100 },
    { name: 'JOGURT', priceCents: 200 },
    { name: 'JOGURT', priceCents: 200 },
    { name: 'KRUH', priceCents: 100 },
  ],
}

type Item = { name: string; priceCents: number }

function draft(items: Item[] = EXPECTED.items, extra: Partial<ReceiptDraft> = {}): ReceiptDraft {
  return {
    store: 'EASY BEER',
    date: '2026-12-21',
    totalCents: 600,
    items: items.map((item) => ({ ...item, quantityText: null, discountCents: 0 })),
    skippedDiscounts: [],
    warnings: [],
    ...extra,
  }
}

const [spinach, yogurt, yogurt2, bread] = EXPECTED.items as [Item, Item, Item, Item]

describe('scoreDraft', () => {
  it('is ready when everything is right, whatever the case, accents or order', () => {
    const score = scoreDraft(
      EXPECTED,
      draft([bread, yogurt, { name: 'Mlada spinaca', priceCents: 100 }, yogurt2]),
    )
    expect(score).toMatchObject({ grade: 'ready', itemsRight: 4, itemsExpected: 4, mistakes: [] })
  })

  it('counts any of the accepted store names', () => {
    expect(scoreDraft(EXPECTED, draft(undefined, { store: 'Podjetje d.o.o.' })).storeOk).toBe(true)
    expect(scoreDraft(EXPECTED, draft(undefined, { store: null })).storeOk).toBe(false)
  })

  it('is small fixes with one or two mistakes and the right total', () => {
    const score = scoreDraft(
      EXPECTED,
      draft([spinach, yogurt, yogurt2, { name: 'KRUH', priceCents: 110 }], { date: null }),
    )
    expect(score.grade).toBe('small_fixes')
    expect(score.itemsRight).toBe(3)
    expect(score.mistakes).toEqual([
      'date: – instead of 2026-12-21',
      'price of KRUH: 1.10 instead of 1.00',
    ])
  })

  it('is unusable with three mistakes', () => {
    const score = scoreDraft(EXPECTED, draft([spinach], {}))
    expect(score.mistakes).toHaveLength(3)
    expect(score.grade).toBe('unusable')
  })

  it('is unusable when only the total is wrong', () => {
    const score = scoreDraft(EXPECTED, draft(undefined, { totalCents: 601 }))
    expect(score.grade).toBe('unusable')
    expect(score.mistakes).toEqual(['total: 6.01 instead of 6.00'])
  })

  it('tells an unclear name from a missing and an extra item', () => {
    const score = scoreDraft(
      EXPECTED,
      draft([
        spinach,
        yogurt,
        yogurt2,
        { name: 'XQZ', priceCents: 100 },
        { name: 'DDV', priceCents: 5 },
      ]),
    )
    expect(score.mistakes).toEqual(['name: "XQZ" instead of "KRUH"', 'extra: DDV 0.05'])
  })
})

describe('similarity', () => {
  it('is high for small misreadings and low for other products', () => {
    expect(similarity('KOKOŠJA PAŠT.', 'KOKOSJA PAST')).toBe(1)
    expect(similarity('SMETANA ZA KUHA.', 'SMETANA ZA KUHANJE')).toBeGreaterThan(0.6)
    expect(similarity('TOAST', 'MUFFINI')).toBeLessThan(0.3)
  })
})
