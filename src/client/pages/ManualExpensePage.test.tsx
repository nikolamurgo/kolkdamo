import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { todayIso } from '../../shared/dates'
import { formatLongDate } from '../lib/format'
import type { ReceiptSummary } from '../../shared/schemas'
import { fakeReceipt, mockApi, renderApp } from '../test/render'

// The signed-in test user is A ("Ana", f); the partner is B ("Bor", m).
const nbsp = (s: string | null | undefined) => (s ?? '').replace(/\u00a0/g, ' ')
const owedBox = () => nbsp(screen.getByText(/dolguje|Dolguješ|Nihče/).parentElement!.textContent)

async function openForm() {
  const api = mockApi()
  const view = renderApp('/receipts/new/manual')
  await screen.findByRole('heading', { name: 'Strošek brez računa' })
  return { ...api, ...view }
}

const amountInput = () => screen.getByLabelText('Znesek') as HTMLInputElement
const storeInput = () => screen.getByLabelText('Kje') as HTMLInputElement

describe('Strošek brez računa', () => {
  it('starts with me as payer, shared, today, and nothing owed', async () => {
    await openForm()
    expect(
      (screen.getByRole('radio', { name: 'Ana', checked: true }) as HTMLInputElement).name,
    ).toBe('payer')
    expect(screen.getByRole('radio', { name: 'Skupno' })).toHaveProperty('checked', true)
    expect(
      screen.getByRole('button', {
        name: new RegExp(`Danes, ${formatLongDate(todayIso(), 'sl')}`),
      }),
    ).toBeTruthy()
    expect(owedBox()).toContain('Nihče nikomur ne dolguje')
    expect(owedBox()).toContain('0,00 €')
  })

  it('previews who owes what as the amount, payer and owner change', async () => {
    await openForm()
    fireEvent.change(amountInput(), { target: { value: '12,41' } })
    expect(owedBox()).toBe('Bor ti dolguje6,21 €')

    const [payerBor] = screen.getAllByRole('radio', { name: 'Bor' })
    fireEvent.click(payerBor!)
    expect(owedBox()).toBe('Dolguješ Boru6,21 €')

    const ownerAna = screen.getAllByRole('radio', { name: 'Ana' })[1]!
    fireEvent.click(ownerAna)
    expect(owedBox()).toBe('Dolguješ Boru12,41 €')

    fireEvent.click(screen.getAllByRole('radio', { name: 'Bor' })[1]!)
    expect(owedBox()).toContain('Nihče nikomur ne dolguje')
  })

  it('shows what is missing and sends nothing', async () => {
    const { calls } = await openForm()
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    expect(await screen.findByText('Vpiši znesek, večji od 0 € (npr. 12,40).')).toBeTruthy()
    expect(screen.getByText('Vpiši, kje je bil strošek.')).toBeTruthy()
    expect(amountInput().getAttribute('aria-invalid')).toBe('true')

    fireEvent.change(amountInput(), { target: { value: '0' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    expect(screen.getByText('Vpiši znesek, večji od 0 € (npr. 12,40).')).toBeTruthy()
    expect(calls.filter((c) => c.method === 'POST')).toEqual([])
  })

  it('fills the store from a quick pick', async () => {
    await openForm()
    fireEvent.click(await screen.findByRole('button', { name: 'Hofer' }))
    expect(storeInput().value).toBe('Hofer')
    expect(screen.getByRole('button', { name: 'Hofer' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('saves the expense as a one-item receipt and returns to the list', async () => {
    const { calls, router } = await openForm()
    fireEvent.change(amountInput(), { target: { value: '12,40' } })
    fireEvent.change(storeInput(), { target: { value: ' Tržnica ' } })
    fireEvent.change(screen.getByLabelText(/Za kaj/), { target: { value: 'Zelenjava' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))

    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    const post = calls.find((c) => c.method === 'POST' && c.path === '/api/receipts')
    expect(post?.body).toEqual({
      source: 'manual',
      store: 'Tržnica',
      description: 'Zelenjava',
      date: todayIso(),
      payer: 'A',
      totalCents: 1240,
      items: [{ name: 'Zelenjava', priceCents: 1240, owner: 'S' }],
    })
    expect(await screen.findByText('Tržnica')).toBeTruthy()
    expect(await screen.findByText('Bor ti dolguje')).toBeTruthy()
  })

  it('names the item after the store when there is no description', async () => {
    const { calls, router } = await openForm()
    fireEvent.change(amountInput(), { target: { value: '5' } })
    fireEvent.change(storeInput(), { target: { value: 'Pekarna' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    const post = calls.find((c) => c.method === 'POST')
    expect(post?.body).toMatchObject({
      description: null,
      items: [{ name: 'Pekarna', priceCents: 500, owner: 'S' }],
    })
  })

  it('keeps the form when there is no connection', async () => {
    mockApi({
      handler: ({ method }) => {
        if (method === 'POST') throw new TypeError('Failed to fetch')
        return undefined
      },
    })
    const { router } = renderApp('/receipts/new/manual')
    await screen.findByRole('heading', { name: 'Strošek brez računa' })
    fireEvent.change(amountInput(), { target: { value: '9,99' } })
    fireEvent.change(storeInput(), { target: { value: 'Lidl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Ni povezave. Strošek ni shranjen, poskusi znova.',
    )
    expect(router.state.location.pathname).toBe('/receipts/new/manual')
    expect(amountInput().value).toBe('9,99')
  })

  it('shows the photo option as coming later', async () => {
    await openForm()
    const photo = screen.getByRole('button', { name: /Priloži fotografijo/ })
    expect((photo as HTMLButtonElement).disabled).toBe(true)
    expect(photo.textContent).toContain('Kmalu')
  })
})

describe('Uredi strošek', () => {
  function existing(overrides: Partial<ReceiptSummary> = {}): ReceiptSummary {
    return {
      ...fakeReceipt(
        {
          source: 'manual',
          store: 'Tržnica',
          description: 'Zelenjava',
          date: '2026-11-28',
          payer: 'B',
          totalCents: 1240,
          items: [{ name: 'Zelenjava', priceCents: 1240, owner: 'A' }],
        },
        'B',
      ),
      ...overrides,
    }
  }

  it('fills the form from the receipt and saves the changes in place', async () => {
    const r = existing()
    const { calls, receipts } = mockApi({ receipts: [r] })
    const { router } = renderApp(`/receipts/${r.id}/edit`)
    await screen.findByRole('heading', { name: 'Uredi strošek' })
    expect(amountInput().value).toBe('12,40')
    expect(storeInput().value).toBe('Tržnica')
    expect((screen.getByLabelText(/Za kaj/) as HTMLInputElement).value).toBe('Zelenjava')
    expect(screen.getByRole('button', { name: /28\. 11\. 2026/ })).toBeTruthy()
    expect(screen.getAllByRole('radio', { name: 'Bor' })[0]).toHaveProperty('checked', true)
    expect(screen.getAllByRole('radio', { name: 'Ana' })[1]).toHaveProperty('checked', true)

    fireEvent.change(amountInput(), { target: { value: '15' } })
    fireEvent.click(screen.getByRole('radio', { name: 'Skupno' }))
    fireEvent.click(screen.getByRole('button', { name: 'Shrani spremembe' }))

    await waitFor(() => expect(router.state.location.pathname).toBe(`/receipts/${r.id}`))
    const patch = calls.find((c) => c.method === 'PATCH')
    expect(patch?.path).toBe(`/api/receipts/${r.id}`)
    expect(patch?.body).toMatchObject({
      store: 'Tržnica',
      description: 'Zelenjava',
      date: '2026-11-28',
      payer: 'B',
      totalCents: 1500,
      items: [{ name: 'Zelenjava', priceCents: 1500, owner: 'S' }],
    })
    expect(calls.some((c) => c.method === 'POST')).toBe(false)
    // Ana edited Bor's receipt, so it is marked.
    expect(receipts[0]).toMatchObject({ editedBy: 'A', totalCents: 1500 })
    expect(await screen.findByText(/Uredila Ana/)).toBeTruthy()
  })

  it('refuses to edit a settled receipt', async () => {
    const r = existing({ status: 'settled', settledAt: '2026-11-30T10:00:00.000Z' })
    mockApi({ receipts: [r] })
    renderApp(`/receipts/${r.id}/edit`)
    expect((await screen.findByRole('alert')).textContent).toContain('ni več mogoče urejati')
    expect(screen.queryByRole('button', { name: 'Shrani spremembe' })).toBeNull()
  })

  it('says so when it was settled while editing', async () => {
    const r = existing()
    mockApi({
      receipts: [r],
      handler: ({ method }) =>
        method === 'PATCH'
          ? { status: 409, body: { error: { code: 'receipt_settled' } } }
          : undefined,
    })
    renderApp(`/receipts/${r.id}/edit`)
    await screen.findByRole('heading', { name: 'Uredi strošek' })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani spremembe' }))
    expect((await screen.findByRole('alert')).textContent).toContain('medtem poravnan')
  })
})
