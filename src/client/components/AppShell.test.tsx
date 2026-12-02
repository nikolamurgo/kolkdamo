import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { setLanguage } from '../i18n'
import { mockApi, renderApp } from '../test/render'

describe('app shell', () => {
  beforeEach(() => {
    mockApi()
  })

  it.each([
    ['/', 'Računi'],
    ['/lists', 'Seznami'],
    ['/stats', 'Statistika'],
    ['/settings', 'Nastavitve'],
  ])('renders %s with its title and marks its tab active', async (path, title) => {
    renderApp(path)
    expect(await screen.findByRole('heading', { level: 1, name: title })).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: 'Glavni meni' })
    const active = within(nav).getByRole('link', { current: 'page' })
    expect(active.textContent).toBe(title)
    expect(within(nav).getAllByRole('link')).toHaveLength(4)
  })

  it('navigates between tabs', async () => {
    const { router } = renderApp('/')
    const nav = await screen.findByRole('navigation', { name: 'Glavni meni' })
    fireEvent.click(within(nav).getByRole('link', { name: 'Seznami' }))
    expect(await screen.findByRole('heading', { level: 1, name: 'Seznami' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/lists')
  })

  it('moves the tab pill to the tapped tab', async () => {
    renderApp('/')
    const nav = await screen.findByRole('navigation', { name: 'Glavni meni' })
    const pill = screen.getByTestId('tab-indicator')
    expect(pill.dataset.index).toBe('0')
    fireEvent.click(within(nav).getByRole('link', { name: 'Statistika' }))
    await screen.findByRole('heading', { level: 1, name: 'Statistika' })
    expect(screen.getByTestId('tab-indicator')).toBe(pill)
    expect(pill.dataset.index).toBe('2')
    expect(pill.style.transform).toBe('translateX(200%)')
  })

  it('hides the tab pill on pages outside the tabs', async () => {
    renderApp('/does-not-exist')
    await screen.findByRole('heading', { level: 1, name: 'Strani ni' })
    expect(screen.queryByTestId('tab-indicator')).toBeNull()
  })

  it('shows a friendly page for unknown addresses', async () => {
    renderApp('/does-not-exist')
    expect(await screen.findByRole('heading', { level: 1, name: 'Strani ni' })).toBeTruthy()
    expect(screen.getByRole('link', { name: 'Nazaj na račune' })).toBeTruthy()
  })

  it('switches the whole UI to English from Nastavitve and remembers it', async () => {
    renderApp('/settings')
    const toggle = await screen.findByRole('switch')
    expect(toggle.getAttribute('aria-checked')).toBe('false')
    fireEvent.click(toggle)
    expect(await screen.findByRole('heading', { level: 1, name: 'Settings' })).toBeTruthy()
    expect(screen.getByRole('navigation', { name: 'Main menu' })).toBeTruthy()
    expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true')
    expect(localStorage.getItem('kd.lang')).toBe('en')
    await act(() => setLanguage('sl'))
  })

  it('opens the add sheet; only the manual expense works so far', async () => {
    const { router } = renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: 'Dodaj račun' }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: 'Dodaj račun' })).toBeTruthy()
    for (const name of [/Fotografiraj račun/, /Priloži fotografijo/]) {
      const option = within(dialog).getByRole('button', { name })
      expect((option as HTMLButtonElement).disabled).toBe(true)
      expect(option.textContent).toContain('Kmalu')
    }
    const manual = within(dialog).getByRole('button', { name: /Vnesi brez računa/ })
    expect((manual as HTMLButtonElement).disabled).toBe(false)
    expect(manual.textContent).not.toContain('Kmalu')
    fireEvent.click(manual)
    await waitFor(() => expect(router.state.location.pathname).toBe('/receipts/new/manual'))
  })
})
