import { fireEvent, screen, waitFor, within } from '@testing-library/react'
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

  it('disables Poravnaj vse when there is nothing open', async () => {
    mockApi()
    renderApp('/')
    const settle = await screen.findByRole('button', { name: /Poravnaj vse/ })
    await waitFor(() => expect((settle as HTMLButtonElement).disabled).toBe(true))
    expect(settle.textContent).not.toContain('Kmalu')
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

    const cards = within(screen.getByRole('list', { name: 'Odprti računi' })).getAllByRole('link')
    expect(cards).toHaveLength(2)
    expect(nbsp(cards[0]!.textContent)).toContain('Lidl')
    expect(nbsp(cards[0]!.textContent)).toContain('27. 11. · plačala Ana')
    expect(nbsp(cards[0]!.textContent)).toContain('42,80 €')
    expect(nbsp(cards[0]!.textContent)).toContain('Bor 21,40 €')
    expect(nbsp(cards[1]!.textContent)).toContain('25. 11. · plačal Bor')
    expect(nbsp(cards[1]!.textContent)).toContain('Ti 19,60 €')

    // Each card starts with the payer's avatar: their initial in their colour.
    const [anaPaid, borPaid] = cards.map((card) => within(card).getByTestId('payer-avatar'))
    expect(anaPaid!.textContent).toBe('A')
    expect(anaPaid!.className).toContain('bg-person-a')
    expect(borPaid!.textContent).toBe('B')
    expect(borPaid!.className).toContain('bg-person-b')
  })

  it('uses the dative when the user owes', async () => {
    mockApi({ receipts: [receipt('Hofer', '2026-11-20', 'B', 1000, 'S')] })
    renderApp('/')
    expect(await screen.findByText('Dolguješ Boru')).toBeTruthy()
    expect(nbsp(screen.getByTestId('balance-amount').textContent)).toBe('5,00 €')
    expect(screen.getByRole('button', { name: /Poravnaj vse \(1 račun\)/ })).toBeTruthy()
  })

  it('shows the direction at a glance: colour, verb and arrow', async () => {
    mockApi({ receipts: [receipt('Lidl', '2026-11-27', 'A', 4280, 'S')] })
    renderApp('/')
    const card = await screen.findByRole('region', { name: /^Dobiš · 21,40/ })
    expect(card.getAttribute('data-direction')).toBe('owed_to_me')
    expect(card.className).toContain('bg-brand-dark')
    expect(screen.getByTestId('balance-verb').textContent).toBe('Dobiš')
    expect(card.querySelector('.balance-arrow')!.getAttribute('class')).not.toContain('rotate-180')
  })

  it('turns red with "Plačaš" and the arrow pointing out when the user owes', async () => {
    mockApi({ receipts: [receipt('Hofer', '2026-11-20', 'B', 1000, 'S')] })
    renderApp('/')
    const card = await screen.findByRole('region', { name: /^Plačaš · 5,00\s€ · Dolguješ Boru/ })
    expect(card.getAttribute('data-direction')).toBe('i_owe')
    expect(card.className).toContain('bg-due-dark')
    expect(screen.getByTestId('balance-verb').textContent).toBe('Plačaš')
    expect(card.querySelector('.balance-arrow')!.getAttribute('class')).toContain('rotate-180')
  })

  it('animates only when the direction changes on screen, not on the first load', async () => {
    const { receipts } = mockApi({ receipts: [receipt('Lidl', '2026-11-27', 'A', 1000, 'S')] })
    renderApp('/')
    const card = await screen.findByRole('region', { name: /^Dobiš/ })
    expect(card.className).not.toContain('balance-animated')

    // Bor adds a bigger receipt he paid; the app comes back to the foreground.
    receipts.unshift(receipt('Spar', '2026-11-28', 'B', 5000, 'S'))
    document.dispatchEvent(new Event('visibilitychange'))
    await waitFor(() => expect(card.getAttribute('data-direction')).toBe('i_owe'))
    expect(card.className).toContain('balance-animated')
    expect(card.className).toContain('bg-due-dark')
    expect(screen.getByTestId('balance-verb').textContent).toBe('Plačaš')
  })

  it('uses the plain name in English', async () => {
    localStorage.setItem('kd.lang', 'en')
    mockApi({ receipts: [receipt('Hofer', '2026-11-20', 'B', 1000, 'S')] })
    renderApp('/')
    expect(await screen.findByText('You owe Bor')).toBeTruthy()
    expect(screen.getByTestId('balance-verb').textContent).toBe('You pay')
  })

  it('shows no debt pill when nobody owes anything for a receipt', async () => {
    mockApi({ receipts: [receipt('Petrol', '2026-11-20', 'A', 5000, 'A')] })
    renderApp('/')
    const card = await screen.findByRole('link', { name: /Petrol/ })
    expect(nbsp(card.textContent)).not.toMatch(/Bor \d/)
  })

  it('opens a receipt from its card', async () => {
    const lidl = receipt('Lidl', '2026-11-27', 'A', 4280, 'S')
    mockApi({ receipts: [lidl] })
    const { router } = renderApp('/')
    fireEvent.click(await screen.findByRole('link', { name: /Lidl/ }))
    expect(router.state.location.pathname).toBe(`/receipts/${lidl.id}`)
    expect(await screen.findByRole('heading', { name: 'Račun' })).toBeTruthy()
  })

  it('marks a receipt the other person edited', async () => {
    const edited = { ...receipt('Lidl', '2026-11-27', 'A', 4280, 'S'), editedBy: 'B' as const }
    edited.editedAt = '2026-11-28T10:00:00.000Z'
    mockApi({ receipts: [edited, receipt('Hofer', '2026-11-26', 'A', 1000, 'S')] })
    renderApp('/')
    expect((await screen.findByRole('link', { name: /Lidl/ })).textContent).toContain('urejeno')
    expect(screen.getByRole('link', { name: /Hofer/ }).textContent).not.toContain('urejeno')
  })

  it('shows settled receipts in the Poravnani tab, a page at a time', async () => {
    const settled = (store: string, minute: number): ReceiptSummary => ({
      ...receipt(store, '2026-11-20', 'A', 1000, 'S'),
      status: 'settled',
      settledAt: `2026-11-30T10:0${minute}:00.000Z`,
    })
    mockApi({
      receipts: [
        receipt('Lidl', '2026-11-27', 'A', 4280, 'S'),
        settled('Hofer', 3),
        settled('Spar', 2),
        settled('Tuš', 1),
      ],
    })
    const { router } = renderApp('/')
    const tab = await screen.findByRole('button', { name: 'Poravnani · 3' })
    expect(tab.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(tab)
    expect(router.state.location.search).toBe('?tab=settled')

    const list = await screen.findByRole('list', { name: 'Poravnani računi' })
    expect(
      within(list)
        .getAllByRole('link')
        .map((card) => card.textContent),
    ).toEqual([expect.stringContaining('Hofer'), expect.stringContaining('Spar')])
    expect(within(list).getAllByText('Poravnano')).toHaveLength(2)
    expect(screen.queryByRole('list', { name: 'Odprti računi' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Naloži več' }))
    await waitFor(() => expect(within(list).getAllByRole('link')).toHaveLength(3))
    expect(within(list).getAllByRole('link')[2]!.textContent).toContain('Tuš')
    expect(screen.queryByRole('button', { name: 'Naloži več' })).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'Odprti · 1' }))
    expect(router.state.location.search).toBe('')
    expect(await screen.findByRole('list', { name: 'Odprti računi' })).toBeTruthy()
  })

  it('opens on the Poravnani tab from the URL and says when it is empty', async () => {
    mockApi()
    renderApp('/?tab=settled')
    expect(await screen.findByText('Še ni poravnanih računov')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Poravnani · 0' }).getAttribute('aria-pressed')).toBe(
      'true',
    )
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
