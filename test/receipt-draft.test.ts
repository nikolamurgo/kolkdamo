import { describe, expect, it } from 'vitest'
import { toDraft, type PrintedReceipt } from '../src/shared/receipt-draft'

const TODAY = '2026-12-30'

type Line = PrintedReceipt['lines'][number]

function line(name: string, amount: number, extra: Partial<Line> = {}): Line {
  return {
    name,
    quantity: null,
    quantity_text: null,
    amount_cents: amount,
    included_discount_cents: null,
    ...extra,
  }
}

function printed(receipt: Partial<PrintedReceipt> = {}): PrintedReceipt {
  return {
    store: 'Trgovina',
    date: '2026-12-21',
    total_cents: 300,
    lines: [line('Mleko', 100), line('Kruh', 200)],
    student_voucher_cents: [],
    ...receipt,
  }
}

describe('toDraft', () => {
  it('turns a simple receipt into a draft without warnings', () => {
    expect(toDraft(printed(), TODAY)).toEqual({
      store: 'Trgovina',
      date: '2026-12-21',
      totalCents: 300,
      items: [
        { name: 'Mleko', quantityText: null, priceCents: 100, discountCents: 0 },
        { name: 'Kruh', quantityText: null, priceCents: 200, discountCents: 0 },
      ],
      skippedDiscounts: [],
      warnings: [],
    })
  })

  it('takes discount lines off the item above, also two in a row', () => {
    const draft = toDraft(
      printed({
        total_cents: 228 + 160,
        lines: [
          line('Pašteta', 318, { quantity: 2, quantity_text: '2 x 1,59' }),
          line('Popust', -64),
          line('Popust', -26),
          line('Kumare', 178),
          line('Popust', -18),
        ],
      }),
      TODAY,
    )
    expect(draft.items).toEqual([
      { name: 'Pašteta', quantityText: '2 x 1,59', priceCents: 228, discountCents: 90 },
      { name: 'Kumare', quantityText: null, priceCents: 160, discountCents: 18 },
    ])
    expect(draft.warnings).toEqual([])
  })

  it('shows a discount from its own column without taking it off again', () => {
    const draft = toDraft(
      printed({
        total_cents: 377,
        lines: [line('Čips', 377, { quantity: 2, included_discount_cents: 161 })],
      }),
      TODAY,
    )
    expect(draft.items[0]).toMatchObject({ priceCents: 377, discountCents: 161 })
    expect(draft.warnings).toEqual([])
  })

  it('keeps the right column discount when other discount lines come before it', () => {
    const draft = toDraft(
      printed({
        total_cents: 90 + 150,
        lines: [
          line('Sir', 100),
          line('Popust', -10),
          line('Maslo', 150, { included_discount_cents: 25 }),
        ],
      }),
      TODAY,
    )
    expect(draft.items.map((item) => item.discountCents)).toEqual([10, 25])
  })

  it('warns when the items do not add up to the total', () => {
    expect(toDraft(printed({ total_cents: 301 }), TODAY).warnings).toEqual(['sum_mismatch'])
  })

  it('leaves out a discount larger than its item and warns', () => {
    const draft = toDraft(
      printed({ total_cents: 100, lines: [line('Mleko', 100), line('Popust', -120)] }),
      TODAY,
    )
    expect(draft.items).toHaveLength(1)
    expect(draft.items[0]!.priceCents).toBe(100)
    expect(draft.warnings).toEqual(['discount_exceeds_item'])
    expect(draft.skippedDiscounts).toEqual([{ name: 'Popust', cents: 120, item: 0 }])
  })

  it('warns about everything that is missing', () => {
    const draft = toDraft(
      { store: ' ', date: null, total_cents: null, lines: [], student_voucher_cents: [] },
      TODAY,
    )
    expect(draft).toEqual({
      store: null,
      date: null,
      totalCents: null,
      items: [],
      skippedDiscounts: [],
      warnings: ['store_missing', 'date_missing', 'total_missing', 'no_items'],
    })
  })

  it.each(['2026-12-31', '1999-12-31', '2026-02-30', '21.12.2026', ''])(
    'does not accept the date "%s"',
    (date) => {
      const draft = toDraft(printed({ date }), TODAY)
      expect(draft.date).toBeNull()
      expect(draft.warnings).toEqual(['date_missing'])
    },
  )

  it('accepts a receipt from today', () => {
    expect(toDraft(printed({ date: TODAY }), TODAY).date).toBe(TODAY)
  })

  it('tidies names and keeps them within the limits of a saved receipt', () => {
    const draft = toDraft(
      printed({
        store: `  ${'S'.repeat(80)}`,
        lines: [line('  Kava \n  mleta ', 100), line('N'.repeat(200), 100), line(' ', 100)],
      }),
      TODAY,
    )
    expect(draft.store).toHaveLength(60)
    expect(draft.items.map((item) => item.name)).toEqual(['Kava mleta', 'N'.repeat(120), '?'])
  })
})

describe('student vouchers', () => {
  it('count as a discount on each meal, and only what is left was paid', () => {
    const draft = toDraft(
      printed({
        total_cents: 2700,
        lines: [
          line('BON - Bao buns', 1800, { quantity: 2, quantity_text: '2 x 9,00' }),
          line('BON - Burger', 900, { quantity: 1 }),
        ],
        student_voucher_cents: [519, 519, 519],
      }),
      TODAY,
    )
    expect(draft.totalCents).toBe(1143)
    expect(draft.items.map((i) => [i.priceCents, i.discountCents])).toEqual([
      [762, 1038],
      [381, 519],
    ])
    expect(draft.warnings).toEqual([])
  })

  it('go to the student meal, not to a dearer item', () => {
    const draft = toDraft(
      printed({
        total_cents: 2100,
        lines: [line('Pizza', 1200), line('Študentski meni', 900)],
        student_voucher_cents: [519],
      }),
      TODAY,
    )
    expect(draft.items.map((item) => item.priceCents)).toEqual([1200, 381])
  })

  it('go to the dearest item when none is marked, never to a cheap drink', () => {
    const draft = toDraft(
      printed({
        total_cents: 1100,
        lines: [line('Kava', 200), line('Pizza', 900)],
        student_voucher_cents: [519],
      }),
      TODAY,
    )
    expect(draft.items.map((item) => item.priceCents)).toEqual([200, 381])
  })

  it('warn when there are more vouchers than meals', () => {
    const draft = toDraft(
      printed({
        total_cents: 900,
        lines: [line('Burger', 900, { quantity: 1 })],
        student_voucher_cents: [300, 300],
      }),
      TODAY,
    )
    expect(draft.totalCents).toBe(300)
    expect(draft.items[0]!.priceCents).toBe(600)
    expect(draft.warnings).toEqual(['voucher_unassigned', 'sum_mismatch'])
  })

  it('are not taken off an item worth less than the voucher', () => {
    const draft = toDraft(
      printed({
        total_cents: 600,
        lines: [line('Kava', 200), line('Sok', 400)],
        student_voucher_cents: [519],
      }),
      TODAY,
    )
    expect(draft.totalCents).toBe(81)
    expect(draft.items.map((item) => item.priceCents)).toEqual([200, 400])
    expect(draft.warnings).toEqual(['voucher_unassigned', 'sum_mismatch'])
  })

  it('never make the total negative', () => {
    const draft = toDraft(printed({ total_cents: 300, student_voucher_cents: [519] }), TODAY)
    expect(draft.totalCents).toBeNull()
    expect(draft.warnings).toContain('total_missing')
  })
})
