import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { todayIso } from '../../shared/dates'
import { addDays } from '../../shared/lists'
import { fakeList, fakeListItem, mockApi, renderApp } from '../test/render'

const TODAY = todayIso()

describe('Seznami', () => {
  it('shows an empty state and "Nov seznam" when there are no lists', async () => {
    mockApi()
    renderApp('/lists')
    expect(await screen.findByText('Še ni seznamov')).toBeTruthy()
    expect(screen.getByText('0 aktivnih')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Nov seznam' })).toBeTruthy()
  })

  it('shows each list with who made it, the due date and the progress, most urgent first', async () => {
    mockApi({
      lists: [
        fakeList({ title: 'Hofer – za vikend', dueDate: addDays(TODAY, 5) }, 'A'),
        fakeList({ title: 'Brez roka' }, 'B'),
        fakeList(
          {
            title: 'Lidl nakup',
            dueDate: addDays(TODAY, 1),
            items: [
              fakeListItem({ name: 'Mleko', checkedBy: 'B' }),
              fakeListItem({ name: 'Kruh' }),
              fakeListItem({ name: 'Jajca' }),
            ],
          },
          'B',
        ),
      ],
    })
    renderApp('/lists')
    const list = await screen.findByRole('list', { name: 'Aktivni seznami' })
    const cards = within(list).getAllByRole('link')
    expect(cards.map((card) => within(card).getByRole('heading').textContent)).toEqual([
      'Lidl nakup',
      'Hofer – za vikend',
      'Brez roka',
    ])
    expect(screen.getByText('3 aktivni')).toBeTruthy()

    const lidl = cards[0]!
    expect(within(lidl).getByText('Dodal Bor')).toBeTruthy()
    expect(within(lidl).getByText('1 od 3 kupljeno')).toBeTruthy()
    const urgent = within(lidl).getByTestId('due-pill')
    expect(urgent.textContent).toBe('Rok: jutri')
    expect(urgent.dataset.urgent).toBe('true')
    expect(within(lidl).getByRole('progressbar').getAttribute('aria-valuenow')).toBe('1')

    const hofer = cards[1]!
    expect(within(hofer).getByText('Dodala Ana')).toBeTruthy()
    expect(within(hofer).getByText('Še brez artiklov')).toBeTruthy()
    const later = within(hofer).getByTestId('due-pill')
    expect(later.textContent).toMatch(/^Rok: \w+, \d+\. \d+\.$/)
    expect(later.dataset.urgent).toBeUndefined()

    expect(within(cards[2]!).queryByTestId('due-pill')).toBeNull()
    expect(cards[0]!.getAttribute('href')).toMatch(/^\/lists\//)
  })

  it.each([
    [1, '1 aktiven'],
    [2, '2 aktivna'],
    [4, '4 aktivni'],
    [5, '5 aktivnih'],
  ])('counts %i lists as "%s"', async (count, text) => {
    mockApi({ lists: Array.from({ length: count }, (_, i) => fakeList({ title: `L${i}` })) })
    renderApp('/lists')
    expect(await screen.findByText(text)).toBeTruthy()
  })

  it('marks a list due today, or already past, as urgent', async () => {
    mockApi({
      lists: [
        fakeList({ title: 'Danes', dueDate: TODAY }),
        fakeList({ title: 'Včeraj', dueDate: addDays(TODAY, -1) }),
      ],
    })
    renderApp('/lists')
    await screen.findByText('Danes')
    const pills = screen.getAllByTestId('due-pill')
    expect(pills.map((p) => p.textContent)).toEqual(['Rok: včeraj', 'Rok: danes'])
    expect(pills.every((p) => p.dataset.urgent === 'true')).toBe(true)
  })

  it('creates a list and opens it', async () => {
    const { calls } = mockApi()
    const { router } = renderApp('/lists')
    fireEvent.click(await screen.findByRole('button', { name: 'Nov seznam' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Nov seznam' })).toBeTruthy()
    expect(within(dialog).getByText('Brez roka')).toBeTruthy()

    // Without a name it asks for one and sends nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ustvari seznam' }))
    expect(await within(dialog).findByText('Vpiši ime seznama.')).toBeTruthy()

    fireEvent.change(within(dialog).getByLabelText('Ime seznama'), {
      target: { value: '  Lidl nakup ' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ustvari seznam' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Lidl nakup' })).toBeTruthy()
    expect(router.state.location.pathname).toMatch(/^\/lists\/l\d+$/)
    const posts = calls.filter((c) => c.method === 'POST' && c.path === '/api/lists')
    expect(posts).toHaveLength(1)
    expect(posts[0]!.body).toEqual({ title: 'Lidl nakup', dueDate: null })
  })

  it('keeps the sheet open with a message when creating fails', async () => {
    mockApi({
      handler: ({ path, method }) => {
        if (path === '/api/lists' && method === 'POST') throw new TypeError('Failed to fetch')
        return undefined
      },
    })
    renderApp('/lists')
    fireEvent.click(await screen.findByRole('button', { name: 'Nov seznam' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Ime seznama'), { target: { value: 'Lidl' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ustvari seznam' }))
    expect((await within(dialog).findByRole('alert')).textContent).toBe(
      'Ni povezave. Poskusi znova.',
    )
    expect(within(dialog).getByRole('button', { name: 'Ustvari seznam' })).toBeTruthy()
  })

  it('offers a retry when the lists cannot be loaded', async () => {
    let fail = true
    mockApi({
      lists: [fakeList({ title: 'Lidl' })],
      handler: ({ path }) => (fail && path === '/api/lists' ? { status: 500 } : undefined),
    })
    renderApp('/lists')
    expect(await screen.findByText('Seznamov ni bilo mogoče naložiti.')).toBeTruthy()
    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Poskusi znova' }))
    expect(await screen.findByText('Lidl')).toBeTruthy()
  })

  it('speaks English', async () => {
    localStorage.setItem('kd.lang', 'en')
    mockApi({
      lists: [
        fakeList({
          title: 'Lidl',
          dueDate: addDays(TODAY, 1),
          items: [fakeListItem({ name: 'Milk', checkedBy: 'A' }), fakeListItem({ name: 'Eggs' })],
        }),
        fakeList({ title: 'Hofer' }, 'B'),
      ],
    })
    renderApp('/lists')
    expect(await screen.findByText('2 active')).toBeTruthy()
    expect(screen.getByText('Due tomorrow')).toBeTruthy()
    expect(screen.getByText('1 of 2 bought')).toBeTruthy()
    expect(screen.getByText('Added by Bor')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'New list' })).toBeTruthy()
  })
})

describe('the tab', () => {
  it('reaches the lists from the tab bar', async () => {
    mockApi({ lists: [fakeList({ title: 'Lidl' })] })
    renderApp('/')
    fireEvent.click(await screen.findByRole('link', { name: 'Seznami' }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Seznami'),
    )
    expect(await screen.findByText('Lidl')).toBeTruthy()
  })
})
