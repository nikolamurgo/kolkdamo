import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { todayIso } from '../../shared/dates'
import { addDays } from '../../shared/lists'
import type { ListDetail } from '../../shared/schemas'
import { fakeList, fakeListItem, mockApi, renderApp } from '../test/render'

// The signed-in test user is A ("Ana", f); the partner is B ("Bor", m).

function lidl(overrides: Partial<ListDetail> = {}, createdBy: 'A' | 'B' = 'A') {
  return fakeList(
    {
      title: 'Lidl nakup',
      dueDate: addDays(todayIso(), 1),
      items: [
        fakeListItem({ name: 'Mleko 3,5%', quantity: 2, position: 0 }, 'A'),
        fakeListItem({ name: 'Banane', quantity: 0.5, unit: 'kg', position: 1 }, 'B'),
        fakeListItem({ name: 'Toaletni papir', unit: 'pak.', position: 2 }, 'A'),
        fakeListItem({ name: 'Jajca M', quantity: 10, position: 3, checkedBy: 'B' }, 'B'),
      ],
      ...overrides,
    },
    createdBy,
  )
}

const names = (list: HTMLElement) =>
  within(list)
    .queryAllByTestId('list-item')
    .map((li) => li.querySelector('.truncate')?.textContent)

const toBuy = () => screen.getByRole('list', { name: 'Za kupiti' })
const basket = () => screen.getByRole('list', { name: 'V košarici' })
const sent = (calls: { method: string; path: string; body?: unknown }[], method: string) =>
  calls.filter((c) => c.method === method && c.path.startsWith('/api/lists/'))

describe('Seznam', () => {
  it('shows the items to buy, then the basket', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })).toBeTruthy()
    expect(screen.getByTestId('due-pill').textContent).toMatch(/^Rok: jutri · \w+, \d+\. \d+\.$/)

    expect(names(toBuy())).toEqual(['Mleko 3,5%', 'Banane', 'Toaletni papir'])
    expect(within(toBuy()).getByText('2 kos')).toBeTruthy()
    expect(within(toBuy()).getByText('0,5 kg')).toBeTruthy()
    expect(within(toBuy()).getByText('1 pak.')).toBeTruthy()
    expect(within(toBuy()).getAllByRole('img', { name: 'Dodal Bor' })).toHaveLength(1)
    expect(within(toBuy()).getAllByRole('img', { name: 'Dodala Ana' })).toHaveLength(2)

    expect(screen.getByRole('heading', { name: 'V košarici · 1' })).toBeTruthy()
    expect(names(basket())).toEqual(['Jajca M'])
    expect(within(basket()).getByText('Bor')).toBeTruthy()
  })

  it('shows Zaključi as coming soon', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    const finish = await screen.findByRole('button', { name: /Zaključi/ })
    expect(finish).toHaveProperty('disabled', true)
    expect(finish.textContent).toContain('Kmalu')
  })

  it('moves a ticked item to the basket at once, and back', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Odkljukaj Banane' }))
    // The latest tick goes to the top of the basket, marked as mine.
    expect(names(basket())).toEqual(['Banane', 'Jajca M'])
    expect(within(basket()).getByText('Ti')).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'V košarici · 2' })).toBeTruthy()
    await waitFor(() => expect(sent(calls, 'PATCH')).toHaveLength(1))
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ checked: true })

    fireEvent.click(screen.getByRole('button', { name: 'Vrni Banane na seznam' }))
    expect(names(toBuy())).toEqual(['Mleko 3,5%', 'Banane', 'Toaletni papir'])
    await waitFor(() => expect(sent(calls, 'PATCH')).toHaveLength(2))
    expect(sent(calls, 'PATCH')[1]!.body).toEqual({ checked: false })
  })

  it('says so when everything is in the basket', async () => {
    const list = fakeList({ title: 'Lidl', items: [fakeListItem({ name: 'Kruh' })] })
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Odkljukaj Kruh' }))
    expect(screen.getByText('Vse je v košarici.')).toBeTruthy()
  })

  it('puts a failed tick back and says why', async () => {
    const list = lidl()
    mockApi({
      lists: [list],
      handler: ({ method }) => {
        if (method === 'PATCH') throw new TypeError('Failed to fetch')
        return undefined
      },
    })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Odkljukaj Banane' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Ni povezave. Poskusi znova.')
    await waitFor(() => expect(names(toBuy())).toContain('Banane'))
  })

  it('keeps the newest tap when an older answer arrives late', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    const realFetch = globalThis.fetch
    let releaseFirst!: () => void
    const first = new Promise<void>((resolve) => (releaseFirst = resolve))
    let patches = 0
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.method === 'PATCH' && patches++ === 0) {
        const answer = await realFetch(input, init)
        await first
        return answer
      }
      return realFetch(input, init)
    })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Odkljukaj Banane' }))
    fireEvent.click(screen.getByRole('button', { name: 'Vrni Banane na seznam' }))
    await waitFor(() => expect(patches).toBe(2))
    releaseFirst()
    await new Promise((r) => setTimeout(r, 20))
    expect(names(toBuy())).toContain('Banane')
  })
})

describe('adding items', () => {
  it('adds an item with amount and unit, and keeps the field ready for the next', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    const name = await screen.findByLabelText('Nov artikel')
    const add = screen.getByRole('button', { name: 'Dodaj na seznam' })
    expect(add).toHaveProperty('disabled', true)

    fireEvent.change(name, { target: { value: '  Piščančje prsi ' } })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'g' } })
    fireEvent.click(screen.getByRole('button', { name: 'Več' })) // 1 → 100 g
    fireEvent.click(screen.getByRole('button', { name: 'Več' })) // → 200 g
    fireEvent.click(screen.getByRole('button', { name: 'Več' })) // → 300 g
    fireEvent.click(screen.getByRole('button', { name: 'Manj' })) // → 200 g
    expect(screen.getByRole('textbox', { name: 'Količina' })).toHaveProperty('value', '200')
    fireEvent.click(add)

    expect(names(toBuy())).toEqual(['Mleko 3,5%', 'Banane', 'Toaletni papir', 'Piščančje prsi'])
    expect(within(toBuy()).getByText('200 g')).toBeTruthy()
    expect(name).toHaveProperty('value', '')
    expect(screen.getByRole('textbox', { name: 'Količina' })).toHaveProperty('value', '1')
    expect(screen.getByRole('combobox')).toHaveProperty('value', 'kos')
    expect(document.activeElement).toBe(name)
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1))
    expect(sent(calls, 'POST')[0]!.body).toEqual({
      name: 'Piščančje prsi',
      quantity: 200,
      unit: 'g',
    })
  })

  it('takes a typed decimal amount', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.change(await screen.findByLabelText('Nov artikel'), { target: { value: 'Sir' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Količina' }), {
      target: { value: '0,25' },
    })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'kg' } })
    fireEvent.submit(screen.getByLabelText('Nov artikel').closest('form')!)
    await waitFor(() => expect(sent(calls, 'POST')).toHaveLength(1))
    expect(sent(calls, 'POST')[0]!.body).toEqual({ name: 'Sir', quantity: 0.25, unit: 'kg' })
    expect(within(toBuy()).getByText('0,25 kg')).toBeTruthy()
  })

  it.each(['0', 'abc', '10000', '1,2345', ''])('refuses the amount %j', async (amount) => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.change(await screen.findByLabelText('Nov artikel'), { target: { value: 'Sir' } })
    fireEvent.change(screen.getByRole('textbox', { name: 'Količina' }), {
      target: { value: amount },
    })
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj na seznam' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Vpiši količino, večjo od 0 (npr. 0,5).',
    )
    expect(sent(calls, 'POST')).toHaveLength(0)
  })

  it("doesn't go below one step with −", async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Manj' }))
    expect(screen.getByRole('textbox', { name: 'Količina' })).toHaveProperty('value', '1')
  })

  it('removes an item that could not be saved', async () => {
    const list = lidl()
    mockApi({
      lists: [list],
      handler: ({ method }) => (method === 'POST' ? { status: 500 } : undefined),
    })
    renderApp(`/lists/${list.id}`)
    fireEvent.change(await screen.findByLabelText('Nov artikel'), { target: { value: 'Sir' } })
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj na seznam' }))
    expect((await screen.findByRole('alert')).textContent).toBe('Ni uspelo. Poskusi znova.')
    await waitFor(() => expect(names(toBuy())).not.toContain('Sir'))
  })

  it('explains that a finished list cannot be changed', async () => {
    const list = lidl()
    const api = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByLabelText('Nov artikel')
    api.lists[0]!.status = 'done'
    fireEvent.change(screen.getByLabelText('Nov artikel'), { target: { value: 'Sir' } })
    fireEvent.click(screen.getByRole('button', { name: 'Dodaj na seznam' }))
    expect(await screen.findByText('Seznam je že zaključen.')).toBeTruthy()
    // Reloaded: the list is now read-only.
    expect(await screen.findByText('Seznam je zaključen.')).toBeTruthy()
    expect(screen.queryByLabelText('Nov artikel')).toBeNull()
  })
})

describe('editing and deleting items', () => {
  it('edits an item in the sheet', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Uredi artikel: Banane, 0,5 kg' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText('Artikel')).toHaveProperty('value', 'Banane')
    expect(within(dialog).getByRole('textbox', { name: 'Količina' })).toHaveProperty('value', '0,5')
    fireEvent.change(within(dialog).getByLabelText('Artikel'), { target: { value: 'Banane bio' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Več' }))
    fireEvent.click(within(dialog).getByRole('button', { name: 'Shrani' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(names(toBuy())).toContain('Banane bio')
    expect(within(toBuy()).getByText('1 kg')).toBeTruthy()
    await waitFor(() => expect(sent(calls, 'PATCH')).toHaveLength(1))
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ name: 'Banane bio', quantity: 1, unit: 'kg' })
  })

  it('asks for a name before saving', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: /^Uredi artikel: Banane/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Artikel'), { target: { value: ' ' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Shrani' }))
    expect(await within(dialog).findByText('Vpiši ime artikla.')).toBeTruthy()
    expect(sent(calls, 'PATCH')).toHaveLength(0)
  })

  it('deletes an item from the sheet', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: /^Uredi artikel: Banane/ }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Izbriši artikel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(names(toBuy())).toEqual(['Mleko 3,5%', 'Toaletni papir'])
    await waitFor(() => expect(sent(calls, 'DELETE')).toHaveLength(1))
  })

  it('shows Izbriši after a swipe to the left, and deletes with it', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1 })
    const row = within(toBuy()).getAllByTestId('list-item')[1]!
    const content = within(row).getByTestId('item-content')
    const remove = row.querySelector<HTMLButtonElement>('button[aria-label="Izbriši Banane"]')!
    expect(remove.getAttribute('aria-hidden')).toBe('true')

    fireEvent.pointerDown(content, { clientX: 300, clientY: 20, pointerId: 1 })
    fireEvent.pointerMove(content, { clientX: 260, clientY: 22, pointerId: 1 })
    fireEvent.pointerMove(content, { clientX: 200, clientY: 22, pointerId: 1 })
    fireEvent.pointerUp(content, { clientX: 200, clientY: 22, pointerId: 1 })
    expect(content.style.transform).toBe('translateX(-88px)')
    expect(remove.getAttribute('aria-hidden')).toBe('false')
    // The tap at the end of the swipe doesn't open the sheet.
    fireEvent.click(within(content).getByRole('button', { name: /^Uredi artikel/ }))
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.pointerDown(content, { clientX: 200, clientY: 20, pointerId: 2 })
    fireEvent.pointerMove(content, { clientX: 210, clientY: 21, pointerId: 2 })
    fireEvent.pointerUp(content, { clientX: 210, clientY: 21, pointerId: 2 })
    expect(content.style.transform).toBe('translateX(-88px)')

    fireEvent.click(remove)
    expect(names(toBuy())).toEqual(['Mleko 3,5%', 'Toaletni papir'])
    await waitFor(() => expect(sent(calls, 'DELETE')).toHaveLength(1))
  })

  it('springs back after a short swipe, and closes an open row with a tap', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1 })
    const content = within(toBuy()).getAllByTestId('item-content')[0]!
    fireEvent.pointerDown(content, { clientX: 300, clientY: 20, pointerId: 1 })
    fireEvent.pointerMove(content, { clientX: 280, clientY: 20, pointerId: 1 })
    fireEvent.pointerUp(content, { clientX: 280, clientY: 20, pointerId: 1 })
    expect(content.style.transform).toBe('')

    fireEvent.pointerDown(content, { clientX: 300, clientY: 20, pointerId: 2 })
    fireEvent.pointerMove(content, { clientX: 150, clientY: 20, pointerId: 2 })
    fireEvent.pointerUp(content, { clientX: 150, clientY: 20, pointerId: 2 })
    expect(content.style.transform).toBe('translateX(-88px)')
    // A tap: down and up in place, then the click.
    const tick = within(content).getByRole('button', { name: /^Odkljukaj/ })
    fireEvent.pointerDown(tick, { clientX: 40, clientY: 20, pointerId: 3 })
    fireEvent.pointerUp(tick, { clientX: 40, clientY: 20, pointerId: 3 })
    fireEvent.click(tick)
    expect(content.style.transform).toBe('')
    // That tap only closed the row; nothing was ticked.
    expect(names(basket())).toEqual(['Jajca M'])
  })

  it('leaves a vertical drag to scrolling', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1 })
    const content = within(toBuy()).getAllByTestId('item-content')[0]!
    fireEvent.pointerDown(content, { clientX: 300, clientY: 20, pointerId: 1 })
    fireEvent.pointerMove(content, { clientX: 290, clientY: 80, pointerId: 1 })
    fireEvent.pointerMove(content, { clientX: 200, clientY: 90, pointerId: 1 })
    fireEvent.pointerUp(content, { clientX: 200, clientY: 90, pointerId: 1 })
    expect(content.style.transform).toBe('')
  })
})

describe('editing and deleting the list', () => {
  it('renames the list and changes its due date', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Uredi seznam' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Ime seznama'), {
      target: { value: 'Lidl in Hofer' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Odstrani rok' }))
    expect(within(dialog).getByText('Brez roka')).toBeTruthy()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Shrani' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Lidl in Hofer' })).toBeTruthy()
    expect(screen.queryByTestId('due-pill')).toBeNull()
    expect(sent(calls, 'PATCH')[0]!.body).toEqual({ title: 'Lidl in Hofer', dueDate: null })
  })

  it('sends nothing when nothing changed', async () => {
    const list = lidl()
    const { calls } = mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Uredi seznam' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Shrani' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(sent(calls, 'PATCH')).toHaveLength(0)
  })

  it('lets the creator delete the list after asking', async () => {
    const list = lidl()
    const { calls, lists } = mockApi({ lists: [list] })
    const { router } = renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Uredi seznam' }))
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Izbriši seznam' }),
    )
    const confirm = await screen.findByRole('dialog', { name: 'Izbrišeš seznam?' })
    expect(confirm.textContent).toContain('Seznam Lidl nakup in vsi artikli na njem')
    fireEvent.click(within(confirm).getByRole('button', { name: 'Da, izbriši' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/lists'))
    expect(sent(calls, 'DELETE')).toHaveLength(1)
    expect(lists).toHaveLength(0)
  })

  it("doesn't offer deleting the other person's list", async () => {
    const list = lidl({}, 'B')
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Uredi seznam' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: 'Izbriši seznam' })).toBeNull()
  })
})

describe('other states', () => {
  it('says so when the list does not exist', async () => {
    mockApi()
    const { router } = renderApp('/lists/nope')
    expect(await screen.findByText('Tega seznama ni')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Na sezname' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/lists'))
  })

  it('invites to add the first item to an empty list', async () => {
    const list = fakeList({ title: 'Nov' })
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    expect(await screen.findByText('Seznam je prazen. Dodaj prvi artikel spodaj.')).toBeTruthy()
  })

  it('shows a finished list without ways to change it', async () => {
    const list = lidl({ status: 'done', finishedAt: new Date().toISOString() })
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    expect(await screen.findByText('Seznam je zaključen.')).toBeTruthy()
    expect(screen.queryByLabelText('Nov artikel')).toBeNull()
    expect(screen.queryByRole('button', { name: 'Uredi seznam' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Odkljukaj Banane' })).toHaveProperty(
      'disabled',
      true,
    )
  })

  it('goes back to the lists with Nazaj when opened directly', async () => {
    const list = lidl()
    mockApi({ lists: [list] })
    const { router } = renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Nazaj na sezname' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/lists'))
  })

  it('speaks English', async () => {
    localStorage.setItem('kd.lang', 'en')
    const list = lidl()
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    expect(await screen.findByText('In the basket · 1')).toBeTruthy()
    expect(screen.getByText('1 pack')).toBeTruthy()
    expect(screen.getByText('2 pcs')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Tick Banane' })).toBeTruthy()
    expect(screen.getByPlaceholderText('Add an item …')).toBeTruthy()
  })
})
