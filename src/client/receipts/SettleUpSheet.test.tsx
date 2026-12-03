import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ReceiptSummary } from '../../shared/schemas'
import { fakeReceipt, mockApi, renderApp, TEST_PARTNER, TEST_USER } from '../test/render'

// The signed-in test user is A ("Ana", f); the partner is B ("Bor", m).
const nbsp = (s: string | null | undefined) => (s ?? '').replace(/\u00a0/g, ' ')

function receipt(
  store: string,
  payer: 'A' | 'B',
  amount: number,
  owner: 'A' | 'B' | 'S',
): ReceiptSummary {
  return fakeReceipt(
    {
      source: 'manual',
      store,
      date: '2026-11-27',
      payer,
      totalCents: amount,
      items: [{ name: store, priceCents: amount, owner }],
    },
    payer,
  )
}

/** Lidl: Bor owes 18,95; Müller: Ana owes 6,30; Mercator: Bor owes 15,75. Net: Bor pays 28,40. */
const THREE = () => [
  receipt('Lidl', 'A', 3790, 'S'),
  receipt('Müller', 'B', 1260, 'S'),
  receipt('Mercator', 'A', 1575, 'B'),
]

async function openSheet() {
  fireEvent.click(await screen.findByRole('button', { name: /Poravnaj vse \(3 računi\)/ }))
  return screen.findByRole('dialog')
}

const amount = () => nbsp(screen.getByTestId('settle-amount').textContent)

describe('Poravnaj vse', () => {
  it('lists every open receipt, all ticked, with the net Ana receives', async () => {
    mockApi({ receipts: THREE() })
    renderApp('/')
    const sheet = await openSheet()
    const boxes = within(sheet).getAllByRole('checkbox') as HTMLInputElement[]
    expect(boxes).toHaveLength(3)
    expect(boxes.every((box) => box.checked)).toBe(true)

    expect(nbsp(within(sheet).getByText('Lidl').closest('label')!.textContent)).toContain(
      '27. 11. · Bor dolguje tebi+18,95 €',
    )
    expect(nbsp(within(sheet).getByText('Müller').closest('label')!.textContent)).toContain(
      '27. 11. · ti dolguješ Boru−6,30 €',
    )
    const net = screen.getByTestId('settle-net')
    expect(net.getAttribute('data-direction')).toBe('get')
    expect(net.className).toContain('bg-brand-dark')
    expect(net.textContent).toContain('Dobiš')
    expect(amount()).toBe('28,40 €')
    expect(net.textContent).toContain('Bor ti nakaže')
    expect(net.textContent).toContain('Zapre 3 račune · zneski se medsebojno odštejejo')
  })

  it('updates the net as receipts are unticked, and turns red when Ana would pay', async () => {
    mockApi({ receipts: THREE() })
    renderApp('/')
    const sheet = await openSheet()
    fireEvent.click(within(sheet).getByRole('checkbox', { name: /Lidl/ }))
    expect(amount()).toBe('9,45 €') // 15,75 − 6,30
    fireEvent.click(within(sheet).getByRole('checkbox', { name: /Mercator/ }))

    const net = screen.getByTestId('settle-net')
    expect(net.getAttribute('data-direction')).toBe('pay')
    expect(net.className).toContain('bg-due-dark')
    expect(net.textContent).toContain('Plačaš')
    expect(net.textContent).toContain('Nakažeš Boru')
    expect(net.textContent).toContain('Zapre 1 račun')
    expect(amount()).toBe('6,30 €')
    // Bor receives, so Ana cannot confirm.
    expect(within(sheet).getByText('Bor potrdi, ko prejme denar od tebe.')).toBeTruthy()
    expect(within(sheet).queryByRole('button', { name: /Prejela sem/ })).toBeNull()

    fireEvent.click(within(sheet).getByRole('checkbox', { name: /Müller/ }))
    expect(net.textContent).toContain('Izberi vsaj en račun')
    expect(
      (within(sheet).getByRole('button', { name: 'Zapri izbrane račune' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
  })

  it('settles the selection and leaves the rest open', async () => {
    const { calls, receipts } = mockApi({ receipts: THREE() })
    renderApp('/')
    const sheet = await openSheet()
    fireEvent.click(within(sheet).getByRole('checkbox', { name: /Müller/ }))
    fireEvent.click(within(sheet).getByRole('button', { name: /^Prejela sem 34,70\s€$/ }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    const post = calls.find((c) => c.path === '/api/settlements')
    expect(post?.body).toEqual({
      receiptIds: [receipts[0]!.id, receipts[2]!.id],
      expectedAmountCents: 3470,
      expectedTo: 'A',
    })
    expect(receipts.map((r) => r.status)).toEqual(['settled', 'open', 'settled'])
    // Home reloads: only Müller is open, Ana owes 6,30 and the tab counts two settled.
    expect(await screen.findByText('Odprti · 1')).toBeTruthy()
    expect(screen.getByTestId('balance-verb').textContent).toBe('Plačaš')
    expect(screen.getByRole('button', { name: 'Poravnani · 2' })).toBeTruthy()
  })

  it('lets either person close receipts that net to 0 €', async () => {
    mockApi({
      receipts: [receipt('Lidl', 'A', 1000, 'S'), receipt('Hofer', 'B', 1000, 'S')],
    })
    renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: /Poravnaj vse \(2 računa\)/ }))
    const sheet = await screen.findByRole('dialog')
    expect(amount()).toBe('0,00 €')
    expect(screen.getByTestId('settle-net').textContent).toContain('Sta si kvit')
    fireEvent.click(within(sheet).getByRole('button', { name: 'Zapri izbrane račune' }))
    expect(await screen.findByText('Odprti · 0')).toBeTruthy()
  })

  it('uses the masculine form for Bor', async () => {
    const bor = { ...TEST_PARTNER, email: 'b@example.test', locale: 'sl' as const }
    mockApi({ user: bor, receipts: [receipt('Hofer', 'B', 1000, 'A')] })
    renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: /Poravnaj vse \(1 račun\)/ }))
    const sheet = await screen.findByRole('dialog')
    expect(screen.getByTestId('settle-net').textContent).toContain('Ana ti nakaže')
    expect(within(sheet).getByRole('button', { name: /^Prejel sem 10,00\s€$/ })).toBeTruthy()
  })

  it('reloads and keeps the sheet open when the receipts changed meanwhile', async () => {
    const { receipts } = mockApi({ receipts: THREE() })
    renderApp('/')
    const sheet = await openSheet()
    // Bor edits Mercator while Ana looks at the sheet.
    receipts[2] = { ...receipts[2]!, owedCents: 500 }
    fireEvent.click(within(sheet).getByRole('button', { name: /^Prejela sem 28,40\s€$/ }))
    expect((await within(sheet).findByRole('alert')).textContent).toBe(
      'Računi so se medtem spremenili. Preveri izbor in poskusi znova.',
    )
    await waitFor(() => expect(amount()).toBe('17,65 €'))
    expect(receipts.every((r) => r.status === 'open')).toBe(true)
    fireEvent.click(within(sheet).getByRole('button', { name: /^Prejela sem 17,65\s€$/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('reads in English', async () => {
    localStorage.setItem('kd.lang', 'en')
    mockApi({ user: { ...TEST_USER, locale: 'en' }, receipts: THREE() })
    renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: /Settle all \(3 receipts\)/ }))
    const sheet = await screen.findByRole('dialog')
    expect(screen.getByTestId('settle-net').textContent).toContain('Bor sends you')
    expect(within(sheet).getByRole('button', { name: 'I received €28.40' })).toBeTruthy()
  })
})
