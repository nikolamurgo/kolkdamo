import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { ReceiptSummary } from '../shared/schemas'
import { fakeList, fakeReceipt, mockApi, renderApp, TEST_PARTNER, TEST_USER } from './test/render'

// Edge cases across screens: double taps, slow and failed requests, odd input, big numbers.
// The signed-in test user is A ("Ana", f); the partner is B ("Bor", m).

const nbsp = (s: string | null | undefined) => (s ?? '').replace(/\u00a0/g, ' ')

function receipt(store: string, payer: 'A' | 'B', amount: number, owner: 'A' | 'B' | 'S' = 'S') {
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

/**
 * Holds requests matching `match` until `release()` is called, so a screen stays in its
 * "saving" state long enough for a second tap.
 */
function holdRequests(match: (path: string, method: string) => boolean) {
  const realFetch = globalThis.fetch
  let release!: () => void
  const gate = new Promise<void>((resolve) => (release = resolve))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    if (match(String(input), init?.method ?? 'GET')) await gate
    return realFetch(input, init)
  })
  return { release }
}

/** Taps Poravnaj vse once the balance has loaded and the button is enabled. */
async function openSettleUp() {
  const button = await screen.findByRole('button', { name: /Poravnaj vse/ })
  await waitFor(() => expect(button).toHaveProperty('disabled', false))
  fireEvent.click(button)
  return screen.findByRole('dialog')
}

const posts = (calls: { path: string; method: string; body?: unknown }[], path: string) =>
  calls.filter((c) => c.method === 'POST' && c.path === path)

describe('double taps send one request', () => {
  it('on Prijava', async () => {
    const { calls } = mockApi({
      user: null,
      handler: ({ path }) =>
        path === '/api/auth/login'
          ? { status: 200, body: { user: TEST_USER, partner: TEST_PARTNER } }
          : undefined,
    })
    const { release } = holdRequests((path) => path === '/api/auth/login')
    renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Prijava' })
    fireEvent.change(screen.getByLabelText('E-pošta'), { target: { value: 'a@example.test' } })
    fireEvent.change(screen.getByLabelText('Geslo'), { target: { value: 'secret-password' } })
    const button = screen.getByRole('button', { name: 'Prijava' })
    fireEvent.click(button)
    fireEvent.click(button)
    fireEvent.submit(button.closest('form')!)
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Računi' })).toBeTruthy()
    expect(posts(calls, '/api/auth/login')).toHaveLength(1)
  })

  it('on Shrani strošek', async () => {
    const { calls } = mockApi()
    const { release } = holdRequests(
      (path, method) => path === '/api/receipts' && method === 'POST',
    )
    const { router } = renderApp('/receipts/new/manual')
    await screen.findByRole('heading', { name: 'Strošek brez računa' })
    fireEvent.change(screen.getByLabelText('Znesek'), { target: { value: '12,40' } })
    fireEvent.change(screen.getByLabelText('Kje'), { target: { value: 'Lidl' } })
    const save = screen.getByRole('button', { name: 'Shrani strošek' })
    fireEvent.click(save)
    fireEvent.click(save)
    fireEvent.submit(save.closest('form')!)
    release()
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(posts(calls, '/api/receipts')).toHaveLength(1)
  })

  it('on the confirm button of one receipt', async () => {
    const r = receipt('Lidl', 'A', 4280)
    const { calls } = mockApi({ receipts: [r] })
    const { release } = holdRequests((path) => path.endsWith('/settle'))
    renderApp(`/receipts/${r.id}`)
    fireEvent.click(await screen.findByRole('button', { name: /Bor je plačal 21,40/ }))
    const dialog = await screen.findByRole('dialog')
    const yes = within(dialog).getByRole('button', { name: /Da, prejela sem/ })
    fireEvent.click(yes)
    fireEvent.click(yes)
    release()
    expect(await screen.findByText('Poravnan')).toBeTruthy()
    expect(posts(calls, `/api/receipts/${r.id}/settle`)).toHaveLength(1)
  })

  it('on Prejela sem in Poravnaj vse', async () => {
    const { calls } = mockApi({ receipts: [receipt('Lidl', 'A', 4280)] })
    const { release } = holdRequests((path) => path === '/api/settlements')
    renderApp('/')
    const dialog = await openSettleUp()
    const confirm = within(dialog).getByRole('button', { name: /^Prejela sem 21,40\s€$/ })
    fireEvent.click(confirm)
    fireEvent.click(confirm)
    expect(within(dialog).getByRole('button', { name: 'Shranjujem …' })).toHaveProperty(
      'disabled',
      true,
    )
    // While saving, the receipts can't be changed and the sheet can't be closed.
    expect(within(dialog).getByRole('checkbox', { name: /Lidl/ })).toHaveProperty('disabled', true)
    expect(within(dialog).getByRole('button', { name: 'Prekliči' })).toHaveProperty(
      'disabled',
      true,
    )
    release()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(posts(calls, '/api/settlements')).toHaveLength(1)
  })
})

describe('double taps on lists', () => {
  it('create one list with Ustvari seznam', async () => {
    const { calls } = mockApi()
    const { release } = holdRequests((path, method) => path === '/api/lists' && method === 'POST')
    renderApp('/lists')
    fireEvent.click(await screen.findByRole('button', { name: 'Nov seznam' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Ime seznama'), { target: { value: 'Lidl' } })
    const create = within(dialog).getByRole('button', { name: 'Ustvari seznam' })
    fireEvent.click(create)
    fireEvent.click(create)
    expect(within(dialog).getByRole('button', { name: 'Shranjujem …' })).toHaveProperty(
      'disabled',
      true,
    )
    release()
    expect(await screen.findByRole('heading', { level: 1, name: 'Lidl' })).toBeTruthy()
    expect(posts(calls, '/api/lists')).toHaveLength(1)
  })

  it('add one item with the add button', async () => {
    const list = fakeList({ title: 'Lidl' })
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.change(await screen.findByLabelText('Nov artikel'), { target: { value: 'Kruh' } })
    const add = screen.getByRole('button', { name: 'Dodaj na seznam' })
    fireEvent.click(add)
    fireEvent.click(add)
    fireEvent.submit(add.closest('form')!)
    await waitFor(() => expect(posts(calls, `/api/lists/${list.id}/items`)).toHaveLength(1))
    expect(screen.getAllByTestId('list-item')).toHaveLength(1)
  })
})

describe('Poravnaj vse when things go wrong', () => {
  it('keeps everything open after a network error, and the retry works', async () => {
    let offline = true
    const { calls, receipts } = mockApi({
      receipts: [receipt('Lidl', 'A', 4280)],
      handler: ({ path }) => {
        if (offline && path === '/api/settlements') throw new TypeError('Failed to fetch')
        return undefined
      },
    })
    renderApp('/')
    const dialog = await openSettleUp()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Prejela sem/ }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Ni povezave. Nič ni poravnano, poskusi znova.',
    )
    expect(receipts[0]!.status).toBe('open')

    offline = false
    fireEvent.click(within(dialog).getByRole('button', { name: /^Prejela sem/ }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(receipts[0]!.status).toBe('settled')
    expect(posts(calls, '/api/settlements')).toHaveLength(2)
  })

  it('explains a refusal when the other person is the one to confirm', async () => {
    mockApi({
      receipts: [receipt('Lidl', 'A', 4280)],
      handler: ({ path }) =>
        path === '/api/settlements'
          ? { status: 403, body: { error: { code: 'forbidden' } } }
          : undefined,
    })
    renderApp('/')
    const dialog = await openSettleUp()
    fireEvent.click(within(dialog).getByRole('button', { name: /^Prejela sem/ }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe('Tega ne moreš potrditi.')
  })

  it('starts fully ticked again after the sheet was closed', async () => {
    mockApi({ receipts: [receipt('Lidl', 'A', 4280), receipt('Hofer', 'A', 1000)] })
    renderApp('/')
    let dialog = await openSettleUp()
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /Lidl/ }))
    expect(nbsp(screen.getByTestId('settle-amount').textContent)).toBe('5,00 €')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Prekliči' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    dialog = await openSettleUp()
    expect(
      within(dialog)
        .getAllByRole('checkbox')
        .every((box) => (box as HTMLInputElement).checked),
    ).toBe(true)
    expect(nbsp(screen.getByTestId('settle-amount').textContent)).toBe('26,40 €')
  })

  it('shows a receipt the other person added while the sheet was open, ticked', async () => {
    const { receipts } = mockApi({ receipts: [receipt('Lidl', 'A', 4280)] })
    renderApp('/')
    const dialog = await openSettleUp()
    receipts.unshift(receipt('Spar', 'B', 1000))
    document.dispatchEvent(new Event('visibilitychange'))
    expect(await within(dialog).findByRole('checkbox', { name: /Spar/ })).toHaveProperty(
      'checked',
      true,
    )
    expect(nbsp(screen.getByTestId('settle-amount').textContent)).toBe('16,40 €')
  })
})

describe('the manual expense form with odd amounts', () => {
  async function trySave(amount: string) {
    const api = mockApi()
    renderApp('/receipts/new/manual')
    await screen.findByRole('heading', { name: 'Strošek brez računa' })
    fireEvent.change(screen.getByLabelText('Znesek'), { target: { value: amount } })
    fireEvent.change(screen.getByLabelText('Kje'), { target: { value: 'Lidl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    return api
  }

  it.each(['0', '0,00', '12,345', '-5', 'abc', '100000,01', '1.234,50', ','])(
    'refuses %j and sends nothing',
    async (amount) => {
      const { calls } = await trySave(amount)
      expect(await screen.findByText(/Vpiši znesek/)).toBeTruthy()
      expect(posts(calls, '/api/receipts')).toHaveLength(0)
    },
  )

  it.each([
    ['100000', 10_000_000],
    ['0,01', 1],
    ['1 234,5', 123_450],
    ['12.40 €', 1240],
  ])('accepts %j as %i cents', async (amount, cents) => {
    const { calls } = await trySave(amount)
    await waitFor(() => expect(posts(calls, '/api/receipts')).toHaveLength(1))
    expect(posts(calls, '/api/receipts')[0]!.body).toMatchObject({ totalCents: cents })
  })

  it('refuses a store that is only spaces', async () => {
    const { calls } = mockApi()
    renderApp('/receipts/new/manual')
    await screen.findByRole('heading', { name: 'Strošek brez računa' })
    fireEvent.change(screen.getByLabelText('Znesek'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Kje'), { target: { value: '   ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    expect(await screen.findByText('Vpiši, kje je bil strošek.')).toBeTruthy()
    expect(posts(calls, '/api/receipts')).toHaveLength(0)
  })
})

describe('big numbers and long names on the home screen', () => {
  it('formats the largest amounts with thousands separators', async () => {
    mockApi({
      receipts: [receipt('Avto', 'A', 10_000_000, 'B'), receipt('Pohištvo', 'A', 9_999_999, 'B')],
    })
    renderApp('/')
    await screen.findByText('Bor ti dolguje')
    expect(nbsp(screen.getByTestId('balance-amount').textContent)).toBe('199.999,99 €')
    expect(nbsp(screen.getByRole('link', { name: /Avto/ }).textContent)).toContain('100.000,00 €')
  })

  it('cuts a very long store name instead of pushing the amount off the card', async () => {
    const long = 'Trgovina z izjemno dolgim imenom, ki se ne konča kar tako'
    mockApi({ receipts: [receipt(long, 'A', 1000)] })
    renderApp('/')
    const name = await screen.findByText(long)
    expect(name.className).toContain('truncate')
  })

  it('shows every open receipt in one list, even many of them', async () => {
    const many: ReceiptSummary[] = Array.from({ length: 60 }, (_, i) =>
      receipt(`Trgovina ${i}`, i % 2 ? 'A' : 'B', 100 + i),
    )
    mockApi({ receipts: many })
    renderApp('/')
    expect(await screen.findByText('Odprti · 60')).toBeTruthy()
    expect(
      within(screen.getByRole('list', { name: 'Odprti računi' })).getAllByRole('link'),
    ).toHaveLength(60)
  })
})
