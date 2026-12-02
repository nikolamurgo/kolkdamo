import { screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ReceiptSummary } from '../../shared/schemas'
import { fakeReceipt, mockApi, renderApp } from '../test/render'

// The signed-in test user is A ("Ana", f); the partner is B ("Bor", m).
const nbsp = (s: string | null | undefined) => (s ?? '').replace(/\u00a0/g, ' ')

function receipt(
  store: string,
  date: string,
  payer: 'A' | 'B',
  amount: number,
  owner: 'A' | 'B' | 'S',
): ReceiptSummary {
  return fakeReceipt(
    {
      source: 'manual',
      store,
      date,
      payer,
      totalCents: amount,
      items: [{ name: store, priceCents: amount, owner }],
    },
    payer,
  )
}

describe('home screen (Računi)', () => {
  it('greets the user and shows an even balance with no receipts', async () => {
    mockApi()
    renderApp('/')
    expect(await screen.findByText('Živjo, Ana')).toBeTruthy()
    expect(await screen.findByText('Sta si kvit')).toBeTruthy()
    expect(nbsp(screen.getByTestId('balance-amount').textContent)).toBe('0,00 €')
    expect(await screen.findByText('Še ni računov')).toBeTruthy()
    expect(screen.getByText('Odprti · 0')).toBeTruthy()
  })

  it('keeps the parts that come later visible but disabled', async () => {
    mockApi()
    renderApp('/')
    const settle = await screen.findByRole('button', { name: /Poravnaj vse/ })
    expect((settle as HTMLButtonElement).disabled).toBe(true)
    expect(settle.textContent).toContain('Kmalu')
    const settled = screen.getByRole('button', { name: /Poravnani/ })
    expect((settled as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows what the other person owes, with gendered Slovenian forms', async () => {
    mockApi({
      receipts: [
        receipt('Lidl', '2026-11-27', 'A', 4280, 'S'), // Bor owes 21,40
        receipt('Müller', '2026-11-25', 'B', 1960, 'A'), // Ana owes 19,60
      ],
    })
    renderApp('/')
    expect(await screen.findByText('Bor ti dolguje')).toBeTruthy()
    expect(nbsp(screen.getByTestId('balance-amount').textContent)).toBe('1,80 €')
    expect(screen.getByText('Plačala si')).toBeTruthy()
    expect(screen.getByText('Plačal Bor')).toBeTruthy()
    expect(screen.getByText('Odprti · 2')).toBeTruthy()
    expect(screen.getByRole('button', { name: /Poravnaj vse \(2 računa\)/ })).toBeTruthy()

    const cards = within(screen.getByRole('list', { name: 'Odprti računi' })).getAllByRole(
      'article',
    )
    expect(cards).toHaveLength(2)
    expect(nbsp(cards[0]!.textContent)).toContain('Lidl')
    expect(nbsp(cards[0]!.textContent)).toContain('27. 11. · plačala Ana')
    expect(nbsp(cards[0]!.textContent)).toContain('42,80 €')
    expect(nbsp(cards[0]!.textContent)).toContain('Bor 21,40 €')
    expect(nbsp(cards[1]!.textContent)).toContain('25. 11. · plačal Bor')
    expect(nbsp(cards[1]!.textContent)).toContain('Ti 19,60 €')
  })

  it('uses the dative when the user owes', async () => {
    mockApi({ receipts: [receipt('Hofer', '2026-11-20', 'B', 1000, 'S')] })
    renderApp('/')
    expect(await screen.findByText('Dolguješ Boru')).toBeTruthy()
    expect(nbsp(screen.getByTestId('balance-amount').textContent)).toBe('5,00 €')
    expect(screen.getByRole('button', { name: /Poravnaj vse \(1 račun\)/ })).toBeTruthy()
  })

  it('shows no debt pill when nobody owes anything for a receipt', async () => {
    mockApi({ receipts: [receipt('Petrol', '2026-11-20', 'A', 5000, 'A')] })
    renderApp('/')
    const card = await screen.findByRole('article')
    expect(nbsp(card.textContent)).not.toMatch(/Bor \d/)
  })

  it('offers a retry when loading fails', async () => {
    mockApi({
      handler: ({ path }) =>
        path === '/api/balance'
          ? { status: 500, body: { error: { code: 'internal' } } }
          : undefined,
    })
    renderApp('/')
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Računov ni bilo mogoče naložiti.',
    )
    expect(screen.getByRole('button', { name: 'Poskusi znova' })).toBeTruthy()
  })
})
