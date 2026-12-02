import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { vi } from 'vitest'
import { balanceFor, splitReceipt } from '../../shared/money'
import type {
  AuthUser,
  BalanceInfo,
  CreateReceiptInput,
  Person,
  ReceiptSummary,
} from '../../shared/schemas'
import { AuthProvider } from '../auth/AuthProvider'
import { initI18n } from '../i18n'
import { routes } from '../routes'

export const TEST_USER: AuthUser = {
  id: 'A',
  name: 'Ana',
  email: 'a@example.test',
  locale: 'sl',
  gender: 'f',
  nameDative: 'Ani',
}
export const TEST_PARTNER: Person = { id: 'B', name: 'Bor', gender: 'm', nameDative: 'Boru' }

type FakeResponse = { status: number; body?: unknown }
/** Return undefined to fall through to the default answers. */
type Handler = (req: { path: string; method: string; body: unknown }) => FakeResponse | undefined

/**
 * Replaces fetch with a fake API. By default the user is signed in; pass
 * `user: null` for a signed-out start, or `handler` to answer requests yourself.
 */
export function mockApi(
  options: { user?: AuthUser | null; handler?: Handler; receipts?: ReceiptSummary[] } = {},
) {
  let user = options.user === undefined ? TEST_USER : options.user
  const receipts: ReceiptSummary[] = [...(options.receipts ?? [])]
  const calls: { path: string; method: string; body: unknown }[] = []
  const fallback = ({
    path,
    method,
    body,
  }: {
    path: string
    method: string
    body: unknown
  }): FakeResponse => {
    if (path === '/api/auth/me') {
      return user ? { status: 200, body: { user, partner: TEST_PARTNER } } : unauthorized()
    }
    if (path === '/api/auth/logout') {
      user = null
      return { status: 204 }
    }
    if (!user) return unauthorized()
    if (path === '/api/receipts' && method === 'POST') {
      const receipt = fakeReceipt(body as CreateReceiptInput, user.id)
      receipts.unshift(receipt)
      return { status: 201, body: { receipt } }
    }
    if (path === '/api/receipts?status=open') {
      return { status: 200, body: { receipts: receipts.filter((r) => r.status === 'open') } }
    }
    if (path === '/api/balance') {
      const open = receipts.filter((r) => r.status === 'open')
      const paid = (mine: boolean) =>
        open.filter((r) => (r.payer === user!.id) === mine).reduce((s, r) => s + r.totalCents, 0)
      const balance: BalanceInfo = {
        ...balanceFor(user.id, open),
        openCount: open.length,
        paidByMeCents: paid(true),
        paidByOtherCents: paid(false),
      }
      return { status: 200, body: balance }
    }
    if (path === '/api/stores/recent') {
      return { status: 200, body: { stores: ['Lidl', 'Hofer', 'Mercator', 'Müller'] } }
    }
    return { status: 404, body: { error: { code: 'not_found' } } }
  }
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = {
      path: String(input),
      method: init?.method ?? 'GET',
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
    }
    calls.push(req)
    const res = options.handler?.(req) ?? fallback(req)
    return new Response(res.body === undefined ? null : JSON.stringify(res.body), {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return { calls, receipts, setUser: (next: AuthUser | null) => (user = next) }
}

let nextId = 1

/** A receipt as the server would save it, with the split worked out by the shared math. */
export function fakeReceipt(input: CreateReceiptInput, createdBy: AuthUser['id']): ReceiptSummary {
  const split = splitReceipt(input.payer, input.items)
  return {
    id: `r${nextId++}`,
    source: 'manual',
    store: input.store,
    description: input.description ?? null,
    date: input.date,
    payer: input.payer,
    totalCents: input.totalCents,
    aCents: split.a,
    bCents: split.b,
    sCents: split.s,
    owedCents: split.owed,
    status: 'open',
    settledAt: null,
    createdBy,
    createdAt: new Date().toISOString(),
  }
}

export function unauthorized(): FakeResponse {
  return { status: 401, body: { error: { code: 'unauthorized' } } }
}

/** Renders the whole app at a given URL, like a real visit. Call mockApi() first. */
export function renderApp(path = '/') {
  const i18n = initI18n()
  const router = createMemoryRouter(routes, { initialEntries: [path] })
  const result = render(
    <I18nextProvider i18n={i18n}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
    </I18nextProvider>,
  )
  return { ...result, router, i18n }
}
