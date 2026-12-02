import { act, fireEvent, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { setLanguage } from '../i18n'
import { mockApi, renderApp, TEST_PARTNER, TEST_USER, unauthorized } from '../test/render'

const loginHeading = () => screen.findByRole('heading', { level: 1, name: 'Prijava' })

function fillAndSubmit(email = 'a@example.test', password = 'secret-password') {
  fireEvent.change(screen.getByLabelText('E-pošta'), { target: { value: email } })
  fireEvent.change(screen.getByLabelText('Geslo'), { target: { value: password } })
  fireEvent.click(screen.getByRole('button', { name: 'Prijava' }))
}

/** A fake API where /auth/login answers with the given response. */
function withLoginResponse(status: number, body: unknown) {
  return mockApi({
    user: null,
    handler: ({ path }) => (path === '/api/auth/login' ? { status, body } : undefined),
  })
}

describe('login', () => {
  it('shows the login screen instead of the app when signed out', async () => {
    mockApi({ user: null })
    renderApp('/')
    expect(await loginHeading()).toBeTruthy()
    expect(screen.queryByRole('navigation', { name: 'Glavni meni' })).toBeNull()
  })

  it('signs in with email and password and opens the app', async () => {
    const { calls } = withLoginResponse(200, { user: TEST_USER, partner: TEST_PARTNER })
    const { router } = renderApp('/')
    await loginHeading()
    fillAndSubmit()
    expect(await screen.findByRole('heading', { level: 1, name: 'Računi' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/')
    expect(calls.find((c) => c.path === '/api/auth/login')).toMatchObject({
      method: 'POST',
      body: { email: 'a@example.test', password: 'secret-password' },
    })
  })

  it('returns to the page that was asked for', async () => {
    withLoginResponse(200, { user: TEST_USER, partner: TEST_PARTNER })
    const { router } = renderApp('/stats')
    await loginHeading()
    fillAndSubmit()
    expect(await screen.findByRole('heading', { level: 1, name: 'Statistika' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/stats')
  })

  it.each([
    [401, 'invalid_credentials', 'Napačna e-pošta ali geslo.'],
    [429, 'too_many_attempts', 'Preveč poskusov, poskusi čez 15 min.'],
    [500, 'internal', 'Nekaj je šlo narobe. Poskusi znova.'],
  ])('explains a %i (%s) and stays on the login screen', async (status, code, message) => {
    withLoginResponse(status, { error: { code } })
    renderApp('/')
    await loginHeading()
    fillAndSubmit()
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(screen.getByRole('heading', { level: 1, name: 'Prijava' })).toBeTruthy()
    expect((screen.getByLabelText('E-pošta') as HTMLInputElement).value).toBe('a@example.test')
  })

  it('says when there is no connection', async () => {
    mockApi({
      user: null,
      handler: ({ path }) => {
        if (path === '/api/auth/login') throw new TypeError('Failed to fetch')
        return undefined
      },
    })
    renderApp('/')
    await loginHeading()
    fillAndSubmit()
    expect((await screen.findByRole('alert')).textContent).toBe('Ni povezave. Poskusi znova.')
  })

  it('keeps the button disabled until both fields are filled', async () => {
    mockApi({ user: null })
    renderApp('/')
    await loginHeading()
    const submit = screen.getByRole('button', { name: 'Prijava' }) as HTMLButtonElement
    expect(submit.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('E-pošta'), { target: { value: 'a@example.test' } })
    expect(submit.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText('Geslo'), { target: { value: 'x' } })
    expect(submit.disabled).toBe(false)
  })

  it('uses the right autocomplete hints so iCloud Keychain can fill them', async () => {
    mockApi({ user: null })
    renderApp('/')
    await loginHeading()
    expect(screen.getByLabelText('E-pošta').getAttribute('autocomplete')).toBe('username')
    expect(screen.getByLabelText('Geslo').getAttribute('autocomplete')).toBe('current-password')
  })

  it('shows and hides the password', async () => {
    mockApi({ user: null })
    renderApp('/')
    await loginHeading()
    const input = screen.getByLabelText('Geslo') as HTMLInputElement
    expect(input.type).toBe('password')
    fireEvent.click(screen.getByRole('button', { name: 'Pokaži geslo' }))
    expect(input.type).toBe('text')
    fireEvent.click(screen.getByRole('button', { name: 'Skrij geslo' }))
    expect(input.type).toBe('password')
  })

  it('shows Face ID as not available yet', async () => {
    mockApi({ user: null })
    renderApp('/')
    await loginHeading()
    const faceId = screen.getByRole('button', { name: /Prijava s Face ID/ }) as HTMLButtonElement
    expect(faceId.disabled).toBe(true)
    expect(faceId.textContent).toContain('Kmalu')
  })

  it('switches the login screen to English', async () => {
    mockApi({ user: null })
    renderApp('/')
    await loginHeading()
    fireEvent.click(screen.getByRole('switch'))
    expect(await screen.findByRole('heading', { level: 1, name: 'Sign in' })).toBeTruthy()
    expect(screen.getByLabelText('Password')).toBeTruthy()
    await act(() => setLanguage('sl'))
  })

  it('sends a signed-in user from /login to the app', async () => {
    mockApi()
    const { router } = renderApp('/login')
    expect(await screen.findByRole('heading', { level: 1, name: 'Računi' })).toBeTruthy()
    expect(router.state.location.pathname).toBe('/')
  })
})

describe('signing out and session expiry', () => {
  it('signs out from Nastavitve', async () => {
    const { calls } = mockApi()
    renderApp('/settings')
    expect(await screen.findByText('Ana')).toBeTruthy()
    expect(screen.getByText('Ta naprava je prijavljena')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Odjava' }))
    expect(await loginHeading()).toBeTruthy()
    expect(calls.some((c) => c.path === '/api/auth/logout' && c.method === 'POST')).toBe(true)
  })

  it('shows the login screen when the app returns after the session ran out', async () => {
    const api = mockApi()
    renderApp('/lists')
    await screen.findByRole('heading', { level: 1, name: 'Seznami' })
    api.setUser(null)
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(await loginHeading()).toBeTruthy()
  })

  it('stays in the app when the check fails only because the phone is offline', async () => {
    let offline = false
    mockApi({
      handler: () => {
        if (offline) throw new TypeError('Failed to fetch')
        return undefined
      },
    })
    renderApp('/lists')
    await screen.findByRole('heading', { level: 1, name: 'Seznami' })
    offline = true
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })
    expect(screen.getByRole('heading', { level: 1, name: 'Seznami' })).toBeTruthy()
  })

  it('goes to the login screen when any request reports the session is gone', async () => {
    mockApi({ handler: ({ path }) => (path === '/api/anything' ? unauthorized() : undefined) })
    renderApp('/')
    await screen.findByRole('heading', { level: 1, name: 'Računi' })
    const { api } = await import('../lib/api')
    await act(async () => {
      await api('/anything').catch(() => {})
    })
    expect(await loginHeading()).toBeTruthy()
  })
})
