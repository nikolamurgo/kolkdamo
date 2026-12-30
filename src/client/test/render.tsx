import { render } from '@testing-library/react'
import { I18nextProvider } from 'react-i18next'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { vi } from 'vitest'
import { sortListItems } from '../../shared/lists'
import { balanceFor, canConfirmSettlement, netSettlement, splitReceipt } from '../../shared/money'
import type {
  AuthUser,
  BalanceInfo,
  CreateListInput,
  CreateListItemInput,
  CreateReceiptInput,
  ListDetail,
  ListItem,
  ListSummary,
  Person,
  ReceiptDetail,
  ReceiptSummary,
  SettleUpInput,
} from '../../shared/schemas'
import type { ReceiptDraft } from '../../shared/receipt-draft'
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

/** A receipt that was read well: the items add up to the total. */
export const FAKE_DRAFT: ReceiptDraft = {
  store: 'Lidl',
  date: '2026-11-29',
  totalCents: 847,
  items: [
    { name: 'Mleko', quantityText: '2 x 1,19', priceCents: 238, discountCents: 0 },
    { name: 'Šampon', quantityText: null, priceCents: 249, discountCents: 0 },
    { name: 'Jajca', quantityText: null, priceCents: 360, discountCents: 50 },
  ],
  skippedDiscounts: [],
  warnings: [],
}

type FakeResponse = { status: number; body?: unknown }
/** Return undefined to fall through to the default answers. */
type Handler = (req: {
  path: string
  method: string
  body: unknown
}) => FakeResponse | undefined | Promise<FakeResponse | undefined>

/**
 * Replaces fetch with a fake API. By default the user is signed in; pass
 * `user: null` for a signed-out start, or `handler` to answer requests yourself.
 */
export function mockApi(
  options: {
    user?: AuthUser | null
    handler?: Handler
    receipts?: ReceiptSummary[]
    lists?: ListDetail[]
    /** What POST /ocr reads from any photo. */
    draft?: ReceiptDraft
  } = {},
) {
  let user = options.user === undefined ? TEST_USER : options.user
  const receipts: ReceiptSummary[] = [...(options.receipts ?? [])]
  const lists: ListDetail[] = (options.lists ?? []).map((l) => ({ ...l, items: [...l.items] }))
  const items = new Map<string, ReceiptDetail['items']>()
  const photos = new Map<string, string | null>()
  const uploads: string[] = []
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
    if (path === '/api/uploads' && method === 'POST') {
      const photoKey = `receipts/00000000-0000-4000-8000-${String(nextId++).padStart(12, '0')}.jpg`
      uploads.push(photoKey)
      return { status: 201, body: { photoKey } }
    }
    if (path === '/api/ocr' && method === 'POST') {
      return { status: 200, body: { draft: options.draft ?? FAKE_DRAFT, provider: 'gemini:test' } }
    }
    if (path === '/api/receipts' && method === 'POST') {
      // Same rules as the server: only a finished list, and one receipt per list.
      const listId = (body as CreateReceiptInput).listId
      if (listId) {
        if (lists.find((l) => l.id === listId)?.status !== 'done') {
          return apiError(400, 'invalid_input')
        }
        if (receipts.some((r) => r.listId === listId)) return apiError(409, 'list_has_receipt')
      }
      const receipt = fakeReceipt(body as CreateReceiptInput, user.id)
      receipts.unshift(receipt)
      items.set(receipt.id, itemsOf(body as CreateReceiptInput))
      photos.set(receipt.id, (body as CreateReceiptInput).photoKey ?? null)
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
        if (input.photoKey !== undefined) photos.set(receipt.id, input.photoKey)
        return { status: 200, body: { receipt: receipts[index] } }
      }
      const detail: ReceiptDetail = {
        ...receipt,
        archived: false,
        listTitle: lists.find((l) => l.id === receipt.listId)?.title ?? null,
        photoKey: photos.get(receipt.id) ?? null,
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
    const listAnswer = fakeLists(lists, receipts, user, { path, method, body })
    if (listAnswer) return listAnswer
    if (path === '/api/stores/recent') {
      return { status: 200, body: { stores: ['Lidl', 'Hofer', 'Mercator', 'Müller'] } }
    }
    return { status: 404, body: { error: { code: 'not_found' } } }
  }
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const req = {
      path: String(input),
      method: init?.method ?? 'GET',
      // JSON is parsed; a file (a photo upload) is passed on as it is.
      body: typeof init?.body === 'string' ? JSON.parse(init.body) : (init?.body ?? undefined),
    }
    calls.push(req)
    const res = (await options.handler?.(req)) ?? fallback(req)
    return new Response(res.body === undefined ? null : JSON.stringify(res.body), {
      status: res.status,
      headers: { 'Content-Type': 'application/json' },
    })
  })
  vi.stubGlobal('fetch', fetchMock)
  return {
    calls,
    receipts,
    lists,
    uploads,
    /** Gives a receipt a photo, as if it was saved with one. */
    setPhoto: (receiptId: string, photoKey: string | null) => photos.set(receiptId, photoKey),
    setUser: (next: AuthUser | null) => (user = next),
  }
}

let nextId = 1

/** The lists part of the fake API, with the same rules as the server. */
function fakeLists(
  lists: ListDetail[],
  receipts: ReceiptSummary[],
  user: AuthUser,
  { path, method, body }: { path: string; method: string; body: unknown },
): FakeResponse | undefined {
  const summary = (list: ListDetail): ListSummary => {
    const { items, ...rest } = list
    return {
      ...rest,
      itemCount: items.length,
      checkedCount: items.filter((i) => i.checkedAt !== null).length,
      receiptId: receipts.find((r) => r.listId === list.id)?.id ?? list.receiptId,
    }
  }
  if (path === '/api/lists' && method === 'GET') {
    const active = lists
      .filter((l) => l.status === 'active')
      .sort(
        (a, b) =>
          Number(a.dueDate === null) - Number(b.dueDate === null) ||
          (a.dueDate ?? '').localeCompare(b.dueDate ?? '') ||
          b.createdAt.localeCompare(a.createdAt),
      )
    return { status: 200, body: { lists: active.map(summary) } }
  }
  if (path === '/api/lists?status=done' && method === 'GET') {
    const done = lists
      .filter((l) => l.status === 'done')
      .sort((a, b) => (b.finishedAt ?? '').localeCompare(a.finishedAt ?? ''))
    return { status: 200, body: { lists: done.map(summary) } }
  }
  if (path === '/api/lists' && method === 'POST') {
    const input = body as CreateListInput
    const list: ListDetail = fakeList(
      { title: input.title, dueDate: input.dueDate ?? null },
      user.id,
    )
    lists.push(list)
    return { status: 201, body: { list: summary(list) } }
  }
  const finish = /^\/api\/lists\/([^/?]+)\/finish$/.exec(path)
  if (finish && method === 'POST') {
    const list = lists.find((l) => l.id === decodeURIComponent(finish[1]!))
    if (!list) return apiError(404, 'not_found')
    if (list.status !== 'active') return apiError(409, 'list_done')
    // Items not bought are removed.
    list.status = 'done'
    list.finishedAt = new Date().toISOString()
    list.items = list.items.filter((i) => i.checkedAt !== null)
    return { status: 200, body: { list: { ...summary(list), items: sortListItems(list.items) } } }
  }
  const match = /^\/api\/lists\/([^/?]+)(?:\/items(?:\/([^/?]+))?)?$/.exec(path)
  if (!match) return undefined
  const list = lists.find((l) => l.id === decodeURIComponent(match[1]!))
  if (!list) return apiError(404, 'not_found')
  const isItems = path.includes('/items')
  const itemId = match[2] && decodeURIComponent(match[2])
  if (method !== 'GET' && list.status !== 'active') return apiError(409, 'list_done')
  if (!isItems) {
    if (method === 'GET') {
      return { status: 200, body: { list: { ...summary(list), items: sortListItems(list.items) } } }
    }
    if (method === 'PATCH') {
      Object.assign(list, body as object)
      return { status: 200, body: { list: summary(list) } }
    }
    if (method === 'DELETE') {
      if (list.createdBy !== user.id) return apiError(403, 'forbidden')
      lists.splice(lists.indexOf(list), 1)
      return { status: 204 }
    }
    return undefined
  }
  if (!itemId && method === 'POST') {
    const input = body as CreateListItemInput
    const item = fakeListItem(
      {
        name: input.name,
        quantity: input.quantity ?? 1,
        unit: input.unit ?? 'kos',
        position: Math.max(-1, ...list.items.map((i) => i.position)) + 1,
      },
      user.id,
    )
    list.items.push(item)
    return { status: 201, body: { item } }
  }
  const index = list.items.findIndex((i) => i.id === itemId)
  if (index < 0) return apiError(404, 'not_found')
  if (method === 'DELETE') {
    list.items.splice(index, 1)
    return { status: 204 }
  }
  if (method === 'PATCH') {
    const { checked, ...changes } = body as { checked?: boolean } & Partial<ListItem>
    const current = list.items[index]!
    const tick =
      checked === undefined
        ? {}
        : checked
          ? {
              checkedBy: current.checkedBy ?? user.id,
              checkedAt: current.checkedAt ?? new Date().toISOString(),
            }
          : { checkedBy: null, checkedAt: null }
    list.items[index] = { ...current, ...changes, ...tick }
    return { status: 200, body: { item: list.items[index] } }
  }
  return undefined
}

/** A shopping list as the server would return it. */
export function fakeList(
  values: Partial<ListDetail> & { title: string },
  createdBy: AuthUser['id'] = 'A',
): ListDetail {
  return {
    id: `l${nextId++}`,
    dueDate: null,
    status: 'active',
    createdBy,
    createdAt: new Date(Date.now() + nextId).toISOString(),
    finishedAt: null,
    itemCount: 0,
    checkedCount: 0,
    receiptId: null,
    items: [],
    ...values,
  }
}

/** An item as the server would return it; give `checkedBy` to have it ticked. */
export function fakeListItem(
  values: Partial<ListItem> & { name: string },
  addedBy: AuthUser['id'] = 'A',
): ListItem {
  const id = `i${nextId++}`
  return {
    id,
    quantity: 1,
    unit: 'kos',
    addedBy,
    checkedBy: null,
    checkedAt: values.checkedBy ? new Date(Date.now() + nextId).toISOString() : null,
    position: nextId,
    createdAt: new Date().toISOString(),
    ...values,
  }
}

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
    source: input.source,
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
    listId: input.listId ?? null,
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
