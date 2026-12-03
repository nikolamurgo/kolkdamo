import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { vi } from 'vitest'
import { balanceFor, canConfirmSettlement, netSettlement, splitReceipt } from '../../shared/money'
import type {
  AuthUser,
  BalanceInfo,
  CreateReceiptInput,
  Person,
  ReceiptDetail,
  ReceiptSummary,
  SettleUpInput,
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

/** The other account, as /auth/me returns it for `user`. */
function partnerOf(user: AuthUser): Person {
  if (user.id === 'B') {
    const { id, name, gender, nameDative } = TEST_USER
    return { id, name, gender, nameDative }
  }
  return TEST_PARTNER
}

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
  const items = new Map<string, ReceiptDetail['items']>()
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
      return user ? { status: 200, body: { user, partner: partnerOf(user) } } : unauthorized()
    }
    if (path === '/api/auth/logout') {
      user = null
      return { status: 204 }
    }
    if (!user) return unauthorized()
    if (path === '/api/receipts' && method === 'POST') {
      const receipt = fakeReceipt(body as CreateReceiptInput, user.id)
      receipts.unshift(receipt)
      items.set(receipt.id, itemsOf(body as CreateReceiptInput))
      return { status: 201, body: { receipt } }
    }
    if (path === '/api/settlements' && method === 'POST') {
      // The same checks as the server: all still open, the net as shown, the right person.
      const input = body as SettleUpInput
      const chosen = receipts.filter((r) => input.receiptIds.includes(r.id) && r.status === 'open')
      const net = netSettlement(chosen)
      if (
        chosen.length !== input.receiptIds.length ||
        net.amountCents !== input.expectedAmountCents ||
        net.to !== input.expectedTo
      ) {
        return apiError(409, 'receipts_changed')
      }
      if (!canConfirmSettlement(net, user.id)) return apiError(403, 'forbidden')
      const settledAt = new Date().toISOString()
      for (const r of chosen) {
        receipts[receipts.indexOf(r)] = { ...r, status: 'settled', settledAt }
      }
      const settlement = {
        id: `s${nextId++}`,
        fromUser: net.from,
        toUser: net.to,
        amountCents: net.amountCents,
        confirmedBy: user.id,
        createdAt: settledAt,
        receiptCount: chosen.length,
      }
      return { status: 201, body: { settlement } }
    }
    if (path === '/api/receipts?status=open') {
      return { status: 200, body: { receipts: receipts.filter((r) => r.status === 'open') } }
    }
    if (path.startsWith('/api/receipts?status=settled')) {
      // Pages of two, so tests can reach "Naloži več"; the cursor is the next index.
      const start = Number(new URLSearchParams(path.split('?')[1]).get('cursor') ?? 0)
      const settled = receipts.filter((r) => r.status === 'settled')
      const page = settled.slice(start, start + SETTLED_PAGE)
      const next = start + SETTLED_PAGE < settled.length ? String(start + SETTLED_PAGE) : null
      return { status: 200, body: { receipts: page, nextCursor: next } }
    }
    const match = /^\/api\/receipts\/([^/?]+)(\/settle)?$/.exec(path)
    if (match) {
      const index = receipts.findIndex((r) => r.id === decodeURIComponent(match[1]!))
      const receipt = receipts[index]
      if (!receipt) return { status: 404, body: { error: { code: 'not_found' } } }
      if (match[2] && method === 'POST') {
        if (receipt.payer !== user.id) return apiError(403, 'forbidden')
        if (receipt.status !== 'open') return apiError(409, 'receipt_settled')
        receipts[index] = { ...receipt, status: 'settled', settledAt: new Date().toISOString() }
        return { status: 200, body: { receipt: receipts[index] } }
      }
      if (method === 'DELETE') {
        if (receipt.createdBy !== user.id) return apiError(403, 'forbidden')
        if (receipt.status !== 'open') return apiError(409, 'receipt_settled')
        receipts.splice(index, 1)
        return { status: 204 }
      }
      if (method === 'PATCH') {
        if (receipt.status !== 'open') return apiError(409, 'receipt_settled')
        const input = body as CreateReceiptInput
        const updated = fakeReceipt(input, receipt.createdBy)
        const mark =
          user.id === receipt.createdBy
            ? { editedBy: receipt.editedBy, editedAt: receipt.editedAt }
            : { editedBy: user.id, editedAt: new Date().toISOString() }
        receipts[index] = { ...updated, id: receipt.id, createdAt: receipt.createdAt, ...mark }
        items.set(receipt.id, itemsOf(input))
        return { status: 200, body: { receipt: receipts[index] } }
      }
      const detail: ReceiptDetail = {
        ...receipt,
        archived: false,
        items: items.get(receipt.id) ?? [
          {
            id: `${receipt.id}-0`,
            position: 0,
            name: receipt.description ?? receipt.store,
            quantityText: null,
            priceCents: receipt.totalCents,
            discountCents: 0,
            owner: receipt.sCents > 0 ? 'S' : receipt.aCents > 0 ? 'A' : 'B',
          },
        ],
      }
      return { status: 200, body: { receipt: detail } }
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
        settledCount: receipts.filter((r) => r.status === 'settled').length,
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

/** Page size of the fake settled list. */
export const SETTLED_PAGE = 2

function apiError(status: number, code: string): FakeResponse {
  return { status, body: { error: { code } } }
}

function itemsOf(input: CreateReceiptInput): ReceiptDetail['items'] {
  return input.items.map((item, position) => ({
    id: `item${nextId++}`,
    position,
    name: item.name,
    quantityText: item.quantityText ?? null,
    priceCents: item.priceCents,
    discountCents: item.discountCents ?? 0,
    owner: item.owner,
  }))
}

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
    editedBy: null,
    editedAt: null,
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
