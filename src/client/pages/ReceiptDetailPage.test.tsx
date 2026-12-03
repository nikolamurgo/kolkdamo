import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type { ReceiptSummary } from '../../shared/schemas'
import { fakeReceipt, mockApi, renderApp, TEST_PARTNER, TEST_USER } from '../test/render'

// The signed-in test user is A ("Ana", f); the partner is B ("Bor", m).
const nbsp = (s: string | null | undefined) => (s ?? '').replace(/\u00a0/g, ' ')

function receipt(
  overrides: Partial<ReceiptSummary> & {
    payer?: 'A' | 'B'
    owner?: 'A' | 'B' | 'S'
    amount?: number
    createdBy?: 'A' | 'B'
  } = {},
): ReceiptSummary {
  const { payer = 'A', owner = 'S', amount = 4280, createdBy = payer, ...rest } = overrides
  return {
    ...fakeReceipt(
      {
        source: 'manual',
        store: 'Lidl',
        description: 'Tedenski nakup',
        date: '2026-11-30',
        payer,
        totalCents: amount,
        items: [{ name: 'Tedenski nakup', priceCents: amount, owner }],
      },
      createdBy,
    ),
    ...rest,
  }
}

async function open(r: ReceiptSummary, user = TEST_USER) {
  const api = mockApi({ receipts: [r], user })
  const view = renderApp(`/receipts/${r.id}`)
  await screen.findByRole('heading', { name: 'Lidl' })
  return { ...api, ...view }
}

const sheet = () => screen.findByRole('dialog')

describe('Podrobnosti računa', () => {
  it('shows the store, weekday date, payer, total, debt and split', async () => {
    await open(receipt())
    expect(screen.getByText(/Ponedeljek, 30\. 11\. 2026 · plačala Ana/)).toBeTruthy()
    expect(screen.getByText('Odprt')).toBeTruthy()
    expect(nbsp(screen.getByTestId('receipt-total').textContent)).toBe('42,80 €')
    expect(screen.getByText('Bor ti dolguje')).toBeTruthy()
    expect(nbsp(screen.getByTestId('receipt-owed').textContent)).toBe('21,40 €')

    const split = screen.getByRole('region', { name: 'Razdelitev' })
    expect(nbsp(split.textContent)).toContain('Skupno')
    expect(nbsp(split.textContent)).toContain('1 artikel · po 21,40 €')
  })

  it('lists the items when expanded', async () => {
    await open(receipt())
    const toggle = screen.getByRole('button', { name: 'Vsi artikli · 1' })
    // The list stays in the page so it can open and close smoothly, hidden while closed.
    const list = document.getElementById(toggle.getAttribute('aria-controls')!)!
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(list.getAttribute('aria-hidden')).toBe('true')
    expect(list.hasAttribute('inert')).toBe(true)
    fireEvent.click(toggle)
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(list.getAttribute('aria-hidden')).toBe('false')
    expect(list.hasAttribute('inert')).toBe(false)
    expect(within(list).getByText('Tedenski nakup', { selector: 'li span' })).toBeTruthy()
    fireEvent.click(toggle)
    expect(list.getAttribute('aria-hidden')).toBe('true')
  })

  it('lets the payer confirm the money arrived', async () => {
    const r = receipt()
    const { calls, receipts } = await open(r)
    fireEvent.click(screen.getByRole('button', { name: /Bor je plačal 21,40/ }))
    const dialog = await sheet()
    expect(nbsp(dialog.textContent)).toContain('Ali ti je Bor nakazal 21,40 €?')
    fireEvent.click(within(dialog).getByRole('button', { name: /Da, prejela sem 21,40/ }))

    expect(await screen.findByText(/Poravnano \d/)).toBeTruthy()
    expect(screen.getByText('Poravnan')).toBeTruthy()
    expect(screen.getByText('Bor ti je plačal')).toBeTruthy()
    expect(
      calls.some((c) => c.method === 'POST' && c.path === `/api/receipts/${r.id}/settle`),
    ).toBe(true)
    expect(receipts[0]!.status).toBe('settled')
    // Settled: no more settling, editing or deleting.
    expect(screen.queryByRole('button', { name: /je plačal/ })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Uredi' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Izbriši račun' })).toBeNull()
  })

  it('cancelling the sheet sends nothing', async () => {
    const r = receipt()
    const { calls } = await open(r)
    fireEvent.click(screen.getByRole('button', { name: /Bor je plačal/ }))
    fireEvent.click(within(await sheet()).getByRole('button', { name: 'Prekliči' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(calls.some((c) => c.path.endsWith('/settle'))).toBe(false)
  })

  it('lets the payer close a receipt where nothing is owed', async () => {
    await open(receipt({ owner: 'A' }))
    expect(screen.getByText('Nihče nikomur ne dolguje')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Zapri račun' }))
    const dialog = await sheet()
    expect(dialog.textContent).toContain('Zapreš račun?')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Da, zapri račun' }))
    expect(await screen.findByText(/Poravnano \d/)).toBeTruthy()
  })

  it('tells the person who owes that the payer confirms', async () => {
    await open(receipt({ payer: 'B' }))
    expect(screen.getByText('Dolguješ Boru')).toBeTruthy()
    expect(screen.getByText('Bor potrdi, ko prejme denar.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /je plačal|Zapri račun/ })).toBeNull()
    // Not the creator either: no delete, but editing is allowed.
    expect(screen.queryByRole('button', { name: 'Izbriši račun' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Uredi' })).toBeTruthy()
  })

  it('uses the payer’s gender in the other direction', async () => {
    // Bor signed in, Ana paid and is owed: Bor waits for her to confirm.
    const bor = { ...TEST_PARTNER, email: 'b@example.test', locale: 'sl' as const }
    await open(receipt({ payer: 'A', createdBy: 'A' }), bor)
    expect(screen.getByText('Ana potrdi, ko prejme denar.')).toBeTruthy()
    expect(screen.getByText(/plačala Ana/)).toBeTruthy()
    expect(screen.getByText('Dolguješ Ani')).toBeTruthy()
  })

  it('lets the creator delete it after confirming', async () => {
    const r = receipt({ payer: 'B', createdBy: 'A' })
    const { receipts, router } = await open(r)
    fireEvent.click(screen.getByRole('button', { name: 'Izbriši račun' }))
    const dialog = await sheet()
    expect(nbsp(dialog.textContent)).toContain('Račun Lidl (42,80 €) bo izbrisan za oba.')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Da, izbriši' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(receipts).toHaveLength(0)
  })

  it('shows the error in the sheet when settling fails', async () => {
    const r = receipt()
    mockApi({
      receipts: [r],
      handler: ({ path }) =>
        path.endsWith('/settle')
          ? { status: 409, body: { error: { code: 'receipt_settled' } } }
          : undefined,
    })
    renderApp(`/receipts/${r.id}`)
    fireEvent.click(await screen.findByRole('button', { name: /Bor je plačal/ }))
    fireEvent.click(within(await sheet()).getByRole('button', { name: /Da, prejela/ }))
    expect((await screen.findByRole('alert')).textContent).toBe('Račun je že poravnan.')
  })

  it('tells a settled debt in the past for the person who owed', async () => {
    await open(receipt({ payer: 'B', status: 'settled', settledAt: '2026-12-01T09:00:00.000Z' }))
    expect(screen.getByText('Plačala si Boru')).toBeTruthy()
    expect(screen.getByText('Poravnano 1. 12. 2026')).toBeTruthy()
    expect(screen.queryByText('Bor potrdi, ko prejme denar.')).toBeNull()
  })

  it('uses the plain name for a settled debt in English', async () => {
    localStorage.setItem('kd.lang', 'en')
    await open(receipt({ payer: 'B', status: 'settled', settledAt: '2026-12-01T09:00:00.000Z' }))
    expect(screen.getByText('You paid Bor')).toBeTruthy()
    expect(screen.getByText('Settled 1 Dec 2026')).toBeTruthy()
  })

  it('shows who edited it', async () => {
    await open(receipt({ editedBy: 'B', editedAt: '2026-12-01T09:00:00.000Z' }))
    expect(screen.getByText('Uredil Bor · 1. 12. 2026')).toBeTruthy()
  })

  it('returns to the receipt after editing, and Nazaj then goes home', async () => {
    const r = receipt({ payer: 'B', createdBy: 'B' })
    mockApi({ receipts: [r] })
    const { router } = renderApp('/')
    fireEvent.click(await screen.findByRole('link', { name: /Lidl/ }))
    fireEvent.click(await screen.findByRole('button', { name: 'Uredi' }))
    await screen.findByRole('heading', { name: 'Uredi strošek' })
    fireEvent.change(screen.getByLabelText('Znesek'), { target: { value: '50' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani spremembe' }))

    await waitFor(() => expect(router.state.location.pathname).toBe(`/receipts/${r.id}`))
    await waitFor(() =>
      expect(nbsp(screen.getByTestId('receipt-total').textContent)).toBe('50,00 €'),
    )
    expect(screen.getByText(/Uredila Ana/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Nazaj' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  it('says when the receipt does not exist', async () => {
    mockApi()
    const { router } = renderApp('/receipts/nope')
    expect(await screen.findByText('Tega računa ni')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Na začetek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })
})
