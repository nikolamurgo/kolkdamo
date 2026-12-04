import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { todayIso } from '../../shared/dates'
import type { ListDetail } from '../../shared/schemas'
import { formatShortDate } from '../lib/format'
import { FakeSocket } from '../test/fakeSocket'
import { fakeList, fakeListItem, fakeReceipt, mockApi, renderApp, TEST_USER } from '../test/render'

// Finishing a list (Zaključi) and its receipt. The signed-in user is A ("Ana", f).

const TODAY = formatShortDate(todayIso(), 'sl')

function lidl(overrides: Partial<ListDetail> = {}) {
  return fakeList({
    title: 'Lidl nakup',
    items: [
      fakeListItem({ name: 'Mleko', position: 0, checkedBy: 'A' }, 'A'),
      fakeListItem({ name: 'Kava mleta', position: 1 }, 'B'),
      fakeListItem({ name: 'Kruh', position: 2, checkedBy: 'B' }, 'B'),
    ],
    ...overrides,
  })
}

function doneLidl(overrides: Partial<ListDetail> = {}) {
  return lidl({
    status: 'done',
    finishedAt: new Date().toISOString(),
    items: [fakeListItem({ name: 'Mleko', checkedBy: 'A' }, 'A')],
    ...overrides,
  })
}

const finishCalls = (calls: { method: string; path: string }[]) =>
  calls.filter((c) => c.method === 'POST' && c.path.endsWith('/finish'))

async function openFinish() {
  fireEvent.click(await screen.findByRole('button', { name: 'Zaključi' }))
  return screen.findByRole('dialog')
}

describe('Zaključi nakup', () => {
  it('says how much was bought and which items will be removed', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    const sheet = await openFinish()
    expect(within(sheet).getByRole('heading', { name: 'Zaključi Lidl nakup?' })).toBeTruthy()
    expect(within(sheet).getByText('Kupljeno 2 od 3 artiklov.')).toBeTruthy()
    const unbought = within(sheet).getByTestId('unbought')
    expect(unbought.textContent).toContain('Kava mleta')
    expect(unbought.textContent).toContain('ni kupljeno')
    expect(unbought.textContent).not.toContain('Mleko')
    expect(within(sheet).getByText(/Si prepričana\?/)).toBeTruthy()
    expect(within(sheet).getByRole('button', { name: 'Zaključi in dodaj račun' })).toBeTruthy()
    expect(within(sheet).getByRole('button', { name: 'Samo zaključi' })).toBeTruthy()
  })

  it('asks nothing extra when everything was bought', async () => {
    const list = lidl({ items: [fakeListItem({ name: 'Mleko', checkedBy: 'A' })] })
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    const sheet = await openFinish()
    expect(within(sheet).getByText('Kupljeno 1 od 1 artikla.')).toBeTruthy()
    expect(within(sheet).queryByTestId('unbought')).toBeNull()
  })

  it('names the first four items not bought and counts the rest', async () => {
    const names = ['Kava', 'Sir', 'Jogurt', 'Maslo', 'Riž', 'Moka']
    const list = lidl({ items: names.map((name, i) => fakeListItem({ name, position: i })) })
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    const unbought = within(await openFinish()).getByTestId('unbought')
    expect(within(unbought).getAllByRole('listitem')).toHaveLength(4)
    expect(unbought.textContent).toContain('in še 2 artikla')
    expect(unbought.textContent).not.toContain('Moka')
  })

  it('finishes an empty list too', async () => {
    const list = lidl({ items: [] })
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    expect(within(await openFinish()).getByText('Seznam je prazen.')).toBeTruthy()
  })

  it('Samo zaključi finishes the list and goes back to Seznami', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    const { router } = renderApp(`/lists/${list.id}`)
    const sheet = await openFinish()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Samo zaključi' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/lists'))
    expect(finishCalls(api.calls)).toHaveLength(1)
    // Kava mleta was not bought, so it is gone.
    expect(api.lists[0]!.items.map((i) => i.name)).toEqual(['Mleko', 'Kruh'])
    const done = await screen.findByRole('list', { name: 'Zaključeni seznami' })
    expect(within(done).getByText('Lidl nakup')).toBeTruthy()
    expect(within(done).getByText(`Zaključen ${TODAY}`)).toBeTruthy()
  })

  it('Zaključi in dodaj račun finishes it and adds the receipt for the list', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    const { router } = renderApp(`/lists/${list.id}`)
    fireEvent.click(
      within(await openFinish()).getByRole('button', { name: 'Zaključi in dodaj račun' }),
    )
    // The + sheet opens for this list.
    const add = await screen.findByRole('dialog', { name: 'Dodaj račun' })
    expect(finishCalls(api.calls)).toHaveLength(1)
    fireEvent.click(within(add).getByRole('button', { name: /Vnesi brez računa/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/receipts/new/manual'))
    expect(router.state.location.search).toBe(`?list=${list.id}`)
    expect((await screen.findByTestId('for-list')).textContent).toBe('Za seznam: Lidl nakup')

    fireEvent.change(screen.getByLabelText('Znesek'), { target: { value: '23,80' } })
    fireEvent.change(screen.getByLabelText('Kje'), { target: { value: 'Lidl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    const post = api.calls.find((c) => c.method === 'POST' && c.path === '/api/receipts')
    expect(post?.body).toMatchObject({ listId: list.id, totalCents: 2380, store: 'Lidl' })
    expect(api.receipts[0]!.listId).toBe(list.id)
  })

  it('keeps the list finished when the receipt is left for later', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(
      within(await openFinish()).getByRole('button', { name: 'Zaključi in dodaj račun' }),
    )
    const add = await screen.findByRole('dialog', { name: 'Dodaj račun' })
    fireEvent.click(within(add).getByRole('button', { name: 'Prekliči' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(api.lists[0]!.status).toBe('done')
    const panel = screen.getByTestId('done-panel')
    expect(panel.textContent).toContain(`Zaključen ${TODAY}`)
    // "Dodaj račun" opens the + sheet again.
    fireEvent.click(within(panel).getByRole('button', { name: 'Dodaj račun' }))
    expect(await screen.findByRole('dialog', { name: 'Dodaj račun' })).toBeTruthy()
  })

  it('waits for a tap that is still being saved', async () => {
    const list = lidl()
    let release!: () => void
    const api = mockApi({
      lists: [list],
      handler: ({ method, path }) =>
        method === 'PATCH' && path.includes('/items/')
          ? new Promise((resolve) => {
              release = () => resolve(undefined)
            })
          : undefined,
    })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Odkljukaj Kava mleta' }))
    const sheet = await openFinish()
    // The tick shows already: everything is in the basket.
    expect(within(sheet).getByText('Kupljeno 3 od 3 artiklov.')).toBeTruthy()
    const only = within(sheet).getByRole('button', { name: 'Samo zaključi' })
    expect(only).toHaveProperty('disabled', true)
    await act(async () => release())
    await waitFor(() => expect(only).toHaveProperty('disabled', false))
    fireEvent.click(only)
    await waitFor(() => expect(finishCalls(api.calls)).toHaveLength(1))
    await waitFor(() => expect(api.lists[0]!.items).toHaveLength(3))
  })

  it('shows the finished list when the other phone finished it first', async () => {
    const list = lidl()
    const api = mockApi({
      lists: [list],
      handler: ({ path }) => {
        if (!path.endsWith('/finish')) return undefined
        api.lists[0]!.status = 'done'
        api.lists[0]!.finishedAt = new Date().toISOString()
        return { status: 409, body: { error: { code: 'list_done' } } }
      },
    })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(
      within(await openFinish()).getByRole('button', { name: 'Zaključi in dodaj račun' }),
    )
    expect(await screen.findByTestId('done-panel')).toBeTruthy()
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('keeps the sheet open with the error when finishing fails', async () => {
    const list = lidl()
    mockApi({
      lists: [list],
      handler: ({ path }) =>
        path.endsWith('/finish')
          ? { status: 500, body: { error: { code: 'internal' } } }
          : undefined,
    })
    renderApp(`/lists/${list.id}`)
    const sheet = await openFinish()
    fireEvent.click(within(sheet).getByRole('button', { name: 'Samo zaključi' }))
    expect((await within(sheet).findByRole('alert')).textContent).toBe('Ni uspelo. Poskusi znova.')
    // Still active: the sheet stays over the list.
    expect(within(sheet).getByRole('button', { name: 'Samo zaključi' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Zaključi', hidden: true })).toBeTruthy()
  })

  it('shows the finish live when the other phone finishes the list', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('button', { name: 'Zaključi' })
    await waitFor(() => expect(FakeSocket.latest()).toBeDefined())
    act(() => FakeSocket.latest()!.open())
    api.lists[0]!.status = 'done'
    api.lists[0]!.finishedAt = new Date().toISOString()
    api.lists[0]!.items = api.lists[0]!.items.filter((i) => i.checkedAt !== null)
    act(() => FakeSocket.latest()!.receive({ type: 'changed', listId: list.id, by: 'other' }))
    expect(await screen.findByTestId('done-panel')).toBeTruthy()
    expect(screen.queryByText('Kava mleta')).toBeNull()
  })
})

describe('a finished list', () => {
  it('links to its receipt, and the receipt back to the list', async () => {
    const list = doneLidl()
    const receipt = { ...fakeReceipt(expense(list.id), 'B'), listId: list.id }
    mockApi({ lists: [list], receipts: [receipt] })
    const { router } = renderApp(`/lists/${list.id}`)
    const panel = await screen.findByTestId('done-panel')
    expect(within(panel).queryByRole('button', { name: 'Dodaj račun' })).toBeNull()
    fireEvent.click(within(panel).getByRole('link', { name: /Račun dodan/ }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/receipts/${receipt.id}`))
    const back = await screen.findByTestId('from-list')
    expect(back.textContent).toBe('Iz seznama: Lidl nakup')
    fireEvent.click(back)
    await waitFor(() => expect(router.state.location.pathname).toBe(`/lists/${list.id}`))
  })

  it('says so when nothing was bought', async () => {
    const list = doneLidl({ items: [] })
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    expect(await screen.findByText('Nič ni bilo kupljeno.')).toBeTruthy()
  })

  it('refuses a second receipt for the same list', async () => {
    const list = doneLidl()
    const receipt = { ...fakeReceipt(expense(list.id), 'B'), listId: list.id }
    const api = mockApi({ lists: [list], receipts: [receipt] })
    const { router } = renderApp(`/receipts/new/manual?list=${list.id}`)
    fireEvent.change(await screen.findByLabelText('Znesek'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Kje'), { target: { value: 'Lidl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Ta seznam že ima račun. Strošek ni shranjen.',
    )
    expect(router.state.location.pathname).toBe('/receipts/new/manual')
    expect(api.receipts).toHaveLength(1)
  })

  it('goes back to the list from the form', async () => {
    const list = doneLidl()
    mockApi({ lists: [list] })
    const { router } = renderApp(`/receipts/new/manual?list=${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Nazaj' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/lists/${list.id}`))
  })
})

describe('Zaključeni in Seznami', () => {
  it('lists finished lists under the active ones, the latest first', async () => {
    const older = doneLidl({ title: 'Mercator', finishedAt: '2026-11-22T10:00:00.000Z' })
    const newer = doneLidl({ title: 'Hofer' })
    const receipt = { ...fakeReceipt(expense(older.id), 'A'), listId: older.id }
    mockApi({ lists: [lidl(), older, newer], receipts: [receipt] })
    const { router } = renderApp('/lists')
    const done = await screen.findByRole('list', { name: 'Zaključeni seznami' })
    expect(screen.getByRole('heading', { name: 'Zaključeni' })).toBeTruthy()
    const cards = within(done).getAllByRole('link')
    expect(cards.map((c) => c.textContent)).toEqual([
      `HoferZaključen ${TODAY}`,
      'MercatorZaključen 22. 11. · račun dodan',
    ])
    expect(screen.getByRole('list', { name: 'Aktivni seznami' }).textContent).toContain(
      'Lidl nakup',
    )
    fireEvent.click(cards[1]!)
    await waitFor(() => expect(router.state.location.pathname).toBe(`/lists/${older.id}`))
  })

  it('shows no Zaključeni section before anything is finished', async () => {
    mockApi({ lists: [lidl()] })
    renderApp('/lists')
    await screen.findByRole('list', { name: 'Aktivni seznami' })
    expect(screen.queryByRole('heading', { name: 'Zaključeni' })).toBeNull()
  })

  it('keeps finished lists in view when nothing is active', async () => {
    mockApi({ lists: [doneLidl()] })
    renderApp('/lists')
    expect(await screen.findByText(/Ni aktivnih seznamov/)).toBeTruthy()
    expect(screen.getByRole('list', { name: 'Zaključeni seznami' })).toBeTruthy()
    expect(screen.queryByText('Še ni seznamov')).toBeNull()
  })

  it('speaks English', async () => {
    localStorage.setItem('kd.lang', 'en')
    const list = lidl()
    mockApi({ lists: [list, doneLidl({ title: 'Hofer' })] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Finish' }))
    const sheet = await screen.findByRole('dialog')
    expect(within(sheet).getByRole('heading', { name: 'Finish Lidl nakup?' })).toBeTruthy()
    expect(within(sheet).getByText('2 of 3 items bought.')).toBeTruthy()
    expect(within(sheet).getByText(/Anything not bought will be removed/)).toBeTruthy()
    expect(within(sheet).getByRole('button', { name: 'Finish and add receipt' })).toBeTruthy()
    expect(within(sheet).getByRole('button', { name: 'Just finish' })).toBeTruthy()
  })
})

/** A manual expense as the form sends it, for `listId`. */
function expense(listId: string) {
  return {
    source: 'manual' as const,
    store: 'Lidl',
    description: null,
    date: todayIso(),
    payer: TEST_USER.id,
    totalCents: 2380,
    items: [{ name: 'Lidl', priceCents: 2380, owner: 'S' as const }],
    listId,
  }
}
