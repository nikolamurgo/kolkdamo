import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { CLIENT_ID } from '../lib/clientId'
import { FakeSocket } from '../test/fakeSocket'
import { fakeList, fakeListItem, mockApi, renderApp } from '../test/render'

// Live sync: the signed-in user is A ("Ana"), the partner B ("Bor").

const socket = () => FakeSocket.latest()!

/** Waits for the app's connection and opens it. */
async function connected() {
  await waitFor(() => expect(FakeSocket.latest()).toBeDefined())
  act(() => socket().open())
  return socket()
}

function receive(message: unknown) {
  act(() => socket().receive(message))
}

const listGets = (calls: { path: string; method: string }[], path: string) =>
  calls.filter((c) => c.method === 'GET' && c.path === path).length

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: state })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

afterEach(() => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' })
})

function lidl() {
  return fakeList({
    title: 'Lidl nakup',
    items: [
      fakeListItem({ name: 'Mleko', position: 0 }, 'A'),
      fakeListItem({ name: 'Kruh', position: 1 }, 'B'),
    ],
  })
}

describe('Seznami live', () => {
  it('connects to the lists room as Seznami', async () => {
    mockApi({ lists: [lidl()] })
    renderApp('/lists')
    const ws = await connected()
    expect(ws.url).toMatch(new RegExp(`/api/lists/live\\?client=${CLIENT_ID}$`))
    expect(ws.views()).toEqual([null])
  })

  it('shows when the other person is in a list', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp('/lists')
    const card = await screen.findByRole('link', { name: /Lidl nakup/ })
    await connected()
    expect(within(card).getByText('Dodala Ana')).toBeTruthy()

    receive({ type: 'presence', lists: { [list.id]: ['B'] } })
    expect(within(card).getByText('Bor je zdaj v seznamu')).toBeTruthy()
    expect(within(card).queryByText('Dodala Ana')).toBeNull()

    // Ana herself being there (another phone) is not news.
    receive({ type: 'presence', lists: { [list.id]: ['A'] } })
    expect(within(card).queryByText('Bor je zdaj v seznamu')).toBeNull()
    expect(within(card).getByText('Dodala Ana')).toBeTruthy()
  })

  it('shows a new list and new ticks from the other phone at once', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp('/lists')
    await screen.findByText('0 od 2 kupljeno')
    await connected()

    list.items[0]!.checkedAt = new Date().toISOString()
    list.items[0]!.checkedBy = 'B'
    api.lists.push(fakeList({ title: 'Hofer' }, 'B'))
    receive({ type: 'changed', listId: list.id, by: 'bor-phone-1' })
    expect(await screen.findByText('1 od 2 kupljeno')).toBeTruthy()
    expect(screen.getByRole('link', { name: /Hofer/ })).toBeTruthy()
  })

  it('reloads after reconnecting, in case it missed something', async () => {
    const api = mockApi({ lists: [lidl()] })
    renderApp('/lists')
    await screen.findByRole('link', { name: /Lidl nakup/ })
    await connected()
    await waitFor(() => expect(listGets(api.calls, '/api/lists')).toBe(2))

    api.lists.push(fakeList({ title: 'Hofer' }, 'B'))
    act(() => socket().drop())
    await waitFor(() => expect(FakeSocket.sockets).toHaveLength(2), { timeout: 2000 })
    act(() => socket().open())
    expect(await screen.findByRole('link', { name: /Hofer/ })).toBeTruthy()
  })

  it('closes the connection outside the lists', async () => {
    mockApi({ lists: [lidl()] })
    renderApp('/lists')
    const ws = await connected()
    fireEvent.click(within(screen.getByRole('navigation')).getByRole('link', { name: 'Računi' }))
    await waitFor(() => expect(ws.closedByApp).toBe(true))
    expect(FakeSocket.sockets).toHaveLength(1)
  })
})

describe('Seznam live', () => {
  it('tells the room which list is open, and Seznami again on the way back', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp('/lists')
    const ws = await connected()
    fireEvent.click(await screen.findByRole('link', { name: /Lidl nakup/ }))
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    await waitFor(() => expect(ws.views()).toEqual([null, list.id]))

    fireEvent.click(screen.getByRole('button', { name: 'Nazaj na sezname' }))
    await waitFor(() => expect(ws.views()).toEqual([null, list.id, null]))
    // One connection the whole way.
    expect(FakeSocket.sockets).toHaveLength(1)
  })

  it('shows the other person’s ticks and new items at once', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    await connected()

    const stored = api.lists[0]!
    stored.items[1]!.checkedAt = new Date().toISOString()
    stored.items[1]!.checkedBy = 'B'
    stored.items.push(fakeListItem({ name: 'Jogurt', position: 2 }, 'B'))
    receive({ type: 'changed', listId: list.id, by: 'bor-phone-1' })

    const basket = await screen.findByRole('list', { name: 'V košarici' })
    expect(within(basket).getByText('Kruh')).toBeTruthy()
    expect(within(screen.getByRole('list', { name: 'Za kupiti' })).getByText('Jogurt')).toBeTruthy()
  })

  it('skips news about its own changes and about other lists', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    await connected()
    const path = `/api/lists/${list.id}`
    await waitFor(() => expect(listGets(api.calls, path)).toBe(2))

    receive({ type: 'changed', listId: list.id, by: CLIENT_ID })
    receive({ type: 'changed', listId: 'another-list', by: 'bor-phone-1' })
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(listGets(api.calls, path)).toBe(2)
  })

  it('keeps a tick that is still saving when the other phone’s change arrives', async () => {
    const list = lidl()
    let release: (() => void) | undefined
    const api = mockApi({
      lists: [list],
      handler: ({ method }) =>
        method === 'PATCH'
          ? new Promise((resolve) => {
              release = () => resolve(undefined)
            })
          : undefined,
    })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    await connected()

    fireEvent.click(screen.getByRole('button', { name: 'Odkljukaj Mleko' }))
    // Bor adds an item meanwhile; the reload doesn't have Ana's tick yet.
    api.lists[0]!.items.push(fakeListItem({ name: 'Jogurt', position: 2 }, 'B'))
    receive({ type: 'changed', listId: list.id, by: 'bor-phone-1' })
    await screen.findByText('Jogurt')
    expect(within(screen.getByRole('list', { name: 'V košarici' })).getByText('Mleko')).toBeTruthy()

    // The save goes through; the tick stays.
    await act(async () => release?.())
    await waitFor(() => expect(api.lists[0]!.items[0]!.checkedBy).toBe('A'))
    expect(within(screen.getByRole('list', { name: 'V košarici' })).getByText('Mleko')).toBeTruthy()
  })

  it('shows "Oba v živo" while both are in the list', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    await connected()
    expect(screen.queryByTestId('live-pill')).toBeNull()

    receive({ type: 'presence', lists: { [list.id]: ['A', 'B'] } })
    const pill = screen.getByTestId('live-pill')
    expect(pill.textContent).toBe('ABOba v živo')
    expect(pill.dataset.state).toBe('together')

    // Bor went back to Seznami.
    receive({ type: 'presence', lists: { [list.id]: ['A'] } })
    expect(screen.queryByTestId('live-pill')).toBeNull()
    // Bor is in another list.
    receive({ type: 'presence', lists: { [list.id]: ['A'], other: ['B'] } })
    expect(screen.queryByTestId('live-pill')).toBeNull()
  })

  it('shows "Povezujem …" while the connection is back on its way, then reloads', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    await connected()
    receive({ type: 'presence', lists: { [list.id]: ['A', 'B'] } })

    act(() => socket().drop())
    expect(screen.getByTestId('live-pill').textContent).toBe('Povezujem …')

    api.lists[0]!.items.push(fakeListItem({ name: 'Jogurt', position: 2 }, 'B'))
    await waitFor(() => expect(FakeSocket.sockets).toHaveLength(2), { timeout: 2000 })
    act(() => socket().open())
    expect(await screen.findByText('Jogurt')).toBeTruthy()
    expect(screen.queryByTestId('live-pill')).toBeNull()
  })

  it('shows that the list is gone when the other person deletes it', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    await connected()

    api.lists.splice(0, 1)
    receive({ type: 'changed', listId: list.id, by: 'bor-phone-1' })
    expect(await screen.findByText('Tega seznama ni')).toBeTruthy()
    expect(screen.queryByRole('textbox', { name: 'Nov artikel' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Uredi seznam' })).toBeNull()
  })

  it('leaves while the app is in the background and comes back with a reload', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    const first = await connected()

    setVisibility('hidden')
    expect(first.closedByApp).toBe(true)

    api.lists[0]!.items.push(fakeListItem({ name: 'Jogurt', position: 2 }, 'B'))
    setVisibility('visible')
    expect(FakeSocket.sockets).toHaveLength(2)
    act(() => socket().open())
    expect(socket().views()).toEqual([list.id])
    expect(await screen.findByText('Jogurt')).toBeTruthy()
  })
})

describe('Seznam live, crossing changes', () => {
  it('does not bring back an item the other person deleted while a tick was saving', async () => {
    const list = lidl()
    let release: (() => void) | undefined
    const api = mockApi({
      lists: [list],
      handler: ({ method }) =>
        method === 'PATCH'
          ? new Promise((resolve) => {
              release = () => resolve(undefined)
            })
          : undefined,
    })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    await connected()

    fireEvent.click(screen.getByRole('button', { name: 'Odkljukaj Kruh' }))
    // Ana's tick is saved, then Bor deletes the item, and the reload arrives first.
    const saved = { ...api.lists[0]!.items[1]! }
    api.lists[0]!.items.splice(1, 1)
    receive({ type: 'changed', listId: list.id, by: 'bor-phone-1' })
    await waitFor(() => expect(screen.queryByText('Kruh')).toBeNull())

    // Now the tick's answer comes back with the item as it was when it was saved.
    api.lists[0]!.items.push(saved)
    await act(async () => release?.())
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PATCH')).toBe(true))
    api.lists[0]!.items.pop()
    await new Promise((resolve) => setTimeout(resolve, 50))
    expect(screen.queryByText('Kruh')).toBeNull()
    expect(screen.getByText('Mleko')).toBeTruthy()
  })
})

describe('live texts in English', () => {
  it('reads well in English', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    const { i18n } = renderApp('/lists')
    await act(async () => {
      await i18n.changeLanguage('en')
    })
    const card = await screen.findByRole('link', { name: /Lidl nakup/ })
    await connected()
    receive({ type: 'presence', lists: { [list.id]: ['B'] } })
    expect(within(card).getByText('Bor is in this list now')).toBeTruthy()

    fireEvent.click(card)
    await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })
    receive({ type: 'presence', lists: { [list.id]: ['A', 'B'] } })
    expect(screen.getByTestId('live-pill').textContent).toBe('ABBoth here, live')
    act(() => socket().drop())
    expect(screen.getByTestId('live-pill').textContent).toBe('Connecting …')
  })
})
