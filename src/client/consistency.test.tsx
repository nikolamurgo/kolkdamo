import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { fakeList, fakeListItem, fakeReceipt, mockApi, renderApp } from './test/render'

// The same look and motion everywhere: titles, press feedback, sheets, slides.

function receipt(store: string, payer: 'A' | 'B', amount: number) {
  return fakeReceipt(
    {
      source: 'manual',
      store,
      date: '2026-11-27',
      payer,
      totalCents: amount,
      items: [{ name: store, priceCents: amount, owner: 'S' }],
    },
    payer,
  )
}

const nav = () => document.documentElement.dataset.nav

afterEach(() => {
  delete document.documentElement.dataset.nav
})

/**
 * Every button and link shares the `press` feedback, except controls that show their
 * state another way: segmented options (a sliding pill), form fields and placeholders
 * for features that come later.
 */
function withoutPress(root: ParentNode = document) {
  return [...root.querySelectorAll<HTMLElement>('button, a[href]')].filter(
    (el) =>
      !el.classList.contains('press') &&
      // A list row lights up as a whole instead.
      !el.hasAttribute('data-row-press') &&
      !el.closest('[role="group"]') &&
      !el.hasAttribute('disabled') &&
      // Hidden helpers for screen readers (e.g. a sheet's "Dismiss") can't be tapped.
      el.getAttribute('tabindex') !== '-1' &&
      !el.closest('[data-slot="date-picker"], .react-aria-DatePicker, [class*="DatePicker"]') &&
      !el.closest('[role="dialog"] [data-slot="calendar"]'),
  )
}

describe('titles', () => {
  it.each([
    ['/', 'Računi'],
    ['/lists', 'Seznami'],
    ['/stats', 'Statistika'],
    ['/settings', 'Nastavitve'],
  ])('%s has its title under the same small line, so it never jumps', async (path, title) => {
    mockApi()
    renderApp(path)
    const h1 = await screen.findByRole('heading', { level: 1, name: title })
    const line = h1.previousElementSibling as HTMLElement
    expect(line.tagName).toBe('SPAN')
    expect(line.className).toContain('text-sm')
    expect(h1.className).toContain('leading-[1.1]')
    expect(h1.className).toContain('text-[32px]')
  })

  it('keeps the tab labels at one weight, only the colour changes', async () => {
    mockApi()
    renderApp('/')
    const tabs = within(await screen.findByRole('navigation')).getAllByRole('link')
    for (const tab of tabs) {
      expect(tab.className).toContain('font-semibold')
      expect(tab.className).not.toContain('font-bold')
      expect(tab.className).toContain('press')
    }
  })
})

describe('press feedback', () => {
  it('is the same on every button and link of the home screen and its sheets', async () => {
    mockApi({ receipts: [receipt('Lidl', 'A', 4280)] })
    renderApp('/')
    await screen.findByRole('link', { name: /Lidl/ })
    expect(withoutPress()).toEqual([])

    const settle = screen.getByRole('button', { name: /Poravnaj vse/ })
    await waitFor(() => expect(settle).toHaveProperty('disabled', false))
    fireEvent.click(settle)
    expect(withoutPress(await screen.findByRole('dialog'))).toEqual([])
  })

  it('is the same on the receipt, its sheets and the form', async () => {
    const r = receipt('Lidl', 'A', 4280)
    mockApi({ receipts: [r] })
    renderApp(`/receipts/${r.id}`)
    fireEvent.click(await screen.findByRole('button', { name: /Bor je plačal/ }))
    expect(withoutPress()).toEqual([])
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Prekliči' }),
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Uredi' }))
    await screen.findByRole('heading', { name: 'Uredi strošek' })
    expect(withoutPress()).toEqual([])
  })

  it('is the same on Seznami and the new-list sheet', async () => {
    mockApi({ lists: [fakeList({ title: 'Lidl' })] })
    renderApp('/lists')
    await screen.findByRole('link', { name: /Lidl/ })
    expect(withoutPress()).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: 'Nov seznam' }))
    expect(withoutPress(await screen.findByRole('dialog'))).toEqual([])
  })

  it('is the same on a list and its sheets', async () => {
    const list = fakeList({
      title: 'Lidl',
      items: [fakeListItem({ name: 'Mleko' }), fakeListItem({ name: 'Kruh', checkedBy: 'B' })],
    })
    mockApi({ lists: [list] })
    renderApp(`/lists/${list.id}`)
    await screen.findByRole('heading', { level: 1, name: 'Lidl' })
    expect(withoutPress()).toEqual([])

    fireEvent.click(screen.getByRole('button', { name: /^Uredi artikel: Mleko/ }))
    let dialog = await screen.findByRole('dialog')
    expect(withoutPress(dialog)).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Prekliči' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Uredi seznam' }))
    dialog = await screen.findByRole('dialog')
    expect(withoutPress(dialog)).toEqual([])
    fireEvent.click(within(dialog).getByRole('button', { name: 'Prekliči' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })

  it('is the same in Nastavitve', async () => {
    mockApi()
    renderApp('/settings')
    await screen.findByRole('button', { name: 'Odjava' })
    expect(withoutPress()).toEqual([])
  })
})

describe('sheets', () => {
  it('all close with Prekliči at the bottom', async () => {
    const r = receipt('Lidl', 'A', 4280)
    mockApi({ receipts: [r] })
    renderApp('/')
    const settle = await screen.findByRole('button', { name: /Poravnaj vse/ })
    await waitFor(() => expect(settle).toHaveProperty('disabled', false))

    fireEvent.click(settle)
    let dialog = await screen.findByRole('dialog')
    expect(within(dialog).queryByRole('button', { name: 'Zapri' })).toBeNull()
    fireEvent.click(within(dialog).getByRole('button', { name: 'Prekliči' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    fireEvent.click(screen.getByRole('button', { name: 'Dodaj račun' }))
    dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Prekliči' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
  })
})

describe('segmented controls', () => {
  const pillOf = (group: HTMLElement) => within(group).getByTestId('segment-pill')

  it('slides the pill between Odprti and Poravnani', async () => {
    mockApi({ receipts: [receipt('Lidl', 'A', 4280)] })
    renderApp('/')
    const group = await screen.findByRole('group', { name: 'Prikaz računov' })
    expect(pillOf(group).dataset.index).toBe('0')
    fireEvent.click(within(group).getByRole('button', { name: /Poravnani/ }))
    await waitFor(() => expect(pillOf(group).dataset.index).toBe('1'))
    expect(pillOf(group).className).toContain('segment-pill')
  })

  it('slides and recolours the payer and owner pills in the form', async () => {
    mockApi()
    renderApp('/receipts/new/manual')
    const payer = (await screen.findByRole('group', { name: 'Kdo je plačal?' })).querySelector(
      'div',
    )!
    expect(pillOf(payer).className).toContain('bg-person-a')
    fireEvent.click(within(payer).getByRole('radio', { name: 'Bor' }))
    expect(pillOf(payer).className).toContain('bg-person-b')
    expect(pillOf(payer).dataset.index).toBe('1')

    const owner = screen.getByRole('group', { name: 'Čigav je strošek?' }).querySelector('div')!
    expect(pillOf(owner).className).toContain('bg-shared')
    expect(pillOf(owner).dataset.index).toBe('2')
    fireEvent.click(within(owner).getByRole('radio', { name: 'Ana' }))
    expect(pillOf(owner).className).toContain('bg-person-a')
    expect(pillOf(owner).dataset.index).toBe('0')
  })
})

describe('every screen change slides the same way', () => {
  it('forward into a receipt, back with Nazaj', async () => {
    const r = receipt('Lidl', 'A', 4280)
    mockApi({ receipts: [r] })
    const { router } = renderApp('/')
    fireEvent.click(await screen.findByRole('link', { name: /Lidl/ }))
    expect(nav()).toBe('forward')
    await screen.findByRole('heading', { name: 'Račun' })

    fireEvent.click(screen.getByRole('button', { name: 'Uredi' }))
    expect(nav()).toBe('forward')
    await screen.findByRole('heading', { name: 'Uredi strošek' })

    fireEvent.click(screen.getByRole('button', { name: 'Nazaj' }))
    expect(nav()).toBe('back')
    await screen.findByRole('heading', { name: 'Račun' })
    fireEvent.click(screen.getByRole('button', { name: 'Nazaj' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  it('forward into a list, back with Nazaj', async () => {
    mockApi({ lists: [fakeList({ title: 'Lidl' })] })
    const { router } = renderApp('/lists')
    fireEvent.click(await screen.findByRole('link', { name: /Lidl/ }))
    expect(nav()).toBe('forward')
    await screen.findByRole('heading', { level: 1, name: 'Lidl' })
    fireEvent.click(screen.getByRole('button', { name: 'Nazaj na sezname' }))
    expect(nav()).toBe('back')
    await waitFor(() => expect(router.state.location.pathname).toBe('/lists'))
  })

  it('forward into a new list, back after deleting it', async () => {
    mockApi()
    const { router } = renderApp('/lists')
    fireEvent.click(await screen.findByRole('button', { name: 'Nov seznam' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Ime seznama'), { target: { value: 'Lidl' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ustvari seznam' }))
    await screen.findByRole('heading', { level: 1, name: 'Lidl' })
    expect(nav()).toBe('forward')

    fireEvent.click(screen.getByRole('button', { name: 'Uredi seznam' }))
    fireEvent.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Izbriši seznam' }),
    )
    fireEvent.click(
      within(await screen.findByRole('dialog', { name: 'Izbrišeš seznam?' })).getByRole('button', {
        name: 'Da, izbriši',
      }),
    )
    await waitFor(() => expect(router.state.location.pathname).toBe('/lists'))
    expect(nav()).toBe('back')
  })

  it('forward to a tab on the right, back to one on the left', async () => {
    mockApi()
    renderApp('/lists')
    const tabs = within(await screen.findByRole('navigation'))
    fireEvent.click(tabs.getByRole('link', { name: 'Nastavitve' }))
    expect(nav()).toBe('forward')
    await screen.findByRole('heading', { level: 1, name: 'Nastavitve' })
    fireEvent.click(tabs.getByRole('link', { name: 'Računi' }))
    expect(nav()).toBe('back')
  })

  it('forward into the expense form, back home after saving', async () => {
    mockApi()
    const { router } = renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: 'Dodaj račun' }))
    fireEvent.click(await screen.findByRole('button', { name: /Vnesi brez računa/ }))
    expect(nav()).toBe('forward')
    await screen.findByRole('heading', { name: 'Strošek brez računa' })
    fireEvent.change(screen.getByLabelText('Znesek'), { target: { value: '5' } })
    fireEvent.change(screen.getByLabelText('Kje'), { target: { value: 'Lidl' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    expect(nav()).toBe('back')
  })
})
