import { env, exports } from 'cloudflare:workers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { CLIENT_ID_HEADER, type LiveServerMessage } from '../src/shared/live'
import { todayIso } from '../src/shared/dates'
import type { CreateReceiptInput, ListDetail, ListItem, ListSummary } from '../src/shared/schemas'
import { MAX_SOCKETS, type ListsRoom } from '../src/worker/rooms/ListsRoom'
import { api, createUser, login, ORIGIN } from './helpers'

let cookieA: string
let cookieB: string
const open: WebSocket[] = []

beforeEach(async () => {
  await createUser('A', 'a@example.test', 'password-a', 'Ana')
  await createUser('B', 'b@example.test', 'password-b', 'Bor')
  cookieA = await login('a@example.test', 'password-a')
  cookieB = await login('b@example.test', 'password-b')
})

// The room outlives a test, so every socket is closed and the room is left empty.
afterEach(async () => {
  for (const ws of open.splice(0)) ws.close(1000, 'done')
  await waitUntilRoomEmpty()
})

async function waitUntilRoomEmpty() {
  const room = (env.ROOMS as DurableObjectNamespace<ListsRoom>).getByName('household')
  for (let i = 0; i < 100 && (await room.connectionCount()) > 0; i++) {
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}

const CLIENT_A = 'client-a-0001'
const CLIENT_B = 'client-b-0001'

function liveRequest(
  init: { cookie?: string; client?: string; origin?: string | null; upgrade?: boolean } = {},
) {
  const headers = new Headers()
  if (init.upgrade !== false) headers.set('Upgrade', 'websocket')
  if (init.cookie) headers.set('Cookie', init.cookie)
  if (init.origin !== null) headers.set('Origin', init.origin ?? ORIGIN)
  const client = init.client ?? CLIENT_A
  return exports.default.fetch(`${ORIGIN}/api/lists/live?client=${encodeURIComponent(client)}`, {
    headers,
  })
}

/** One phone's connection: messages are queued and taken out by `next`. */
async function connect(cookie: string, client: string) {
  const res = await liveRequest({ cookie, client })
  expect(res.status).toBe(101)
  const ws = res.webSocket!
  ws.accept()
  open.push(ws)
  const queue: string[] = []
  const waiting: (() => void)[] = []
  ws.addEventListener('message', (event) => {
    queue.push(event.data as string)
    waiting.splice(0).forEach((wake) => wake())
  })

  /** The first queued message that matches, waiting up to a second for it. */
  async function next<T = LiveServerMessage>(match: (m: LiveServerMessage) => boolean) {
    const deadline = Date.now() + 1000
    for (;;) {
      const index = queue.findIndex((raw) => raw.startsWith('{') && match(JSON.parse(raw)))
      if (index >= 0) return JSON.parse(queue.splice(index, 1)[0]!) as T
      const left = deadline - Date.now()
      if (left <= 0) throw new Error(`No matching message; got ${JSON.stringify(queue)}`)
      await new Promise<void>((resolve) => {
        waiting.push(resolve)
        setTimeout(resolve, left)
      })
    }
  }
  const presence = (lists: Record<string, string[]>) =>
    next((m) => m.type === 'presence' && JSON.stringify(m.lists) === JSON.stringify(lists))
  const changed = () =>
    next<Extract<LiveServerMessage, { type: 'changed' }>>((m) => m.type === 'changed')
  const view = (listId: string | null) => ws.send(JSON.stringify({ type: 'view', listId }))
  return { ws, queue, next, presence, changed, view }
}

async function createList(title: string, cookie = cookieA, client?: string) {
  const res = await api('/lists', {
    method: 'POST',
    body: { title },
    cookie,
    headers: client ? { [CLIENT_ID_HEADER]: client } : undefined,
  })
  expect(res.status).toBe(201)
  return (await res.json<{ list: ListSummary }>()).list
}

/** A manual expense for a finished list ("Zaključi in dodaj račun"). */
function receiptFor(listId: string): CreateReceiptInput {
  return {
    source: 'manual',
    store: 'Hofer',
    date: todayIso(),
    payer: 'B',
    totalCents: 1240,
    items: [{ name: 'Hofer', priceCents: 1240, owner: 'S' }],
    listId,
  }
}

async function addItem(listId: string, name: string, cookie = cookieA, client?: string) {
  const res = await api(`/lists/${listId}/items`, {
    method: 'POST',
    body: { name },
    cookie,
    headers: client ? { [CLIENT_ID_HEADER]: client } : undefined,
  })
  expect(res.status).toBe(201)
  return (await res.json<{ item: ListItem }>()).item
}

describe('opening the live connection', () => {
  it('needs a session', async () => {
    const res = await liveRequest()
    expect(res.status).toBe(401)
  })

  it('needs a WebSocket upgrade', async () => {
    const res = await liveRequest({ cookie: cookieA, upgrade: false })
    expect(res.status).toBe(426)
  })

  it('refuses another site, and a missing origin', async () => {
    expect((await liveRequest({ cookie: cookieA, origin: 'https://evil.test' })).status).toBe(403)
    expect((await liveRequest({ cookie: cookieA, origin: null })).status).toBe(403)
  })

  it('needs a sensible client id', async () => {
    for (const client of ['', 'short', 'a'.repeat(65), 'has space!!']) {
      expect((await liveRequest({ cookie: cookieA, client })).status).toBe(400)
    }
  })

  it('opens with an empty presence', async () => {
    const a = await connect(cookieA, CLIENT_A)
    await a.presence({})
  })

  it('caps the number of sockets', async () => {
    for (let i = 0; i < MAX_SOCKETS; i++) await connect(cookieA, `client-cap-${i}-xx`)
    expect((await liveRequest({ cookie: cookieA, client: 'client-cap-over' })).status).toBe(429)
  })
})

describe('presence', () => {
  it('shows who is on which list, and both on one list', async () => {
    const a = await connect(cookieA, CLIENT_A)
    const b = await connect(cookieB, CLIENT_B)
    a.view('list-1')
    await b.presence({ 'list-1': ['A'] })
    b.view('list-1')
    await a.presence({ 'list-1': ['A', 'B'] })
    await b.presence({ 'list-1': ['A', 'B'] })

    // Back to Seznami: still connected, but no longer on the list.
    b.view(null)
    await a.presence({ 'list-1': ['A'] })
  })

  it('drops a phone that closes the app', async () => {
    const a = await connect(cookieA, CLIENT_A)
    const b = await connect(cookieB, CLIENT_B)
    b.view('list-1')
    await a.presence({ 'list-1': ['B'] })
    b.ws.close(1000, 'hidden')
    await a.presence({})
  })

  it('counts a person once with two phones open on the same list', async () => {
    const a = await connect(cookieA, CLIENT_A)
    const a2 = await connect(cookieA, 'client-a-0002')
    a.view('list-1')
    a2.view('list-1')
    await a.presence({ 'list-1': ['A'] })
    a2.ws.close(1000, 'hidden')
    await a.presence({ 'list-1': ['A'] })
  })

  it('works again after reconnecting', async () => {
    const a = await connect(cookieA, CLIENT_A)
    const b = await connect(cookieB, CLIENT_B)
    b.view('list-1')
    await a.presence({ 'list-1': ['B'] })
    b.ws.close(1000, 'signal lost')
    await a.presence({})
    const again = await connect(cookieB, CLIENT_B)
    again.view('list-1')
    await a.presence({ 'list-1': ['B'] })
  })

  it('ignores messages it does not understand', async () => {
    const a = await connect(cookieA, CLIENT_A)
    const b = await connect(cookieB, CLIENT_B)
    for (const bad of [
      'not json',
      '[]',
      'null',
      JSON.stringify({ type: 'kick', listId: 'list-1' }),
      JSON.stringify({ type: 'view', listId: 42 }),
      JSON.stringify({ type: 'view', listId: 'x'.repeat(65) }),
      JSON.stringify({ type: 'view', listId: '../x' }),
      JSON.stringify({ type: 'view', listId: 'list-1', pad: 'x'.repeat(300) }),
    ]) {
      b.ws.send(bad)
    }
    b.view('list-2')
    // The first presence after the junk is the valid view: nothing else changed it.
    await a.presence({ 'list-2': ['B'] })
    expect(a.queue.filter((raw) => raw.includes('list-1'))).toEqual([])
  })

  it('answers a ping with a pong', async () => {
    const a = await connect(cookieA, CLIENT_A)
    a.ws.send('ping')
    for (let i = 0; i < 50 && !a.queue.includes('pong'); i++) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    expect(a.queue).toContain('pong')
  })
})

describe('changes', () => {
  it('tells both phones about a new list, with who saved it', async () => {
    const a = await connect(cookieA, CLIENT_A)
    const b = await connect(cookieB, CLIENT_B)
    const list = await createList('Lidl', cookieA, CLIENT_A)
    expect(await b.changed()).toEqual({ type: 'changed', listId: list.id, by: CLIENT_A })
    // The phone that saved it hears it too, and skips it by its client id.
    expect(await a.changed()).toEqual({ type: 'changed', listId: list.id, by: CLIENT_A })
  })

  it('sends a change for every kind of saved edit', async () => {
    const list = await createList('Lidl', cookieB)
    const item = await addItem(list.id, 'Mleko', cookieB)
    const done = await createList('Hofer', cookieB)
    const a = await connect(cookieA, CLIENT_A)
    const headers = { [CLIENT_ID_HEADER]: CLIENT_B }
    const itemPath = `/lists/${list.id}/items/${item.id}`

    const edits: [string, { method: string; body?: unknown }][] = [
      [`/lists/${list.id}/items`, { method: 'POST', body: { name: 'Kruh' } }],
      [itemPath, { method: 'PATCH', body: { checked: true } }],
      [itemPath, { method: 'PATCH', body: { checked: false } }],
      [itemPath, { method: 'PATCH', body: { name: 'Mleko 3,5 %', quantity: 2, unit: 'l' } }],
      [itemPath, { method: 'DELETE' }],
      [`/lists/${list.id}`, { method: 'PATCH', body: { title: 'Lidl nakup' } }],
      [`/lists/${list.id}`, { method: 'DELETE' }],
      [`/lists/${done.id}/finish`, { method: 'POST' }],
      [`/receipts`, { method: 'POST', body: receiptFor(done.id) }],
    ]
    for (const [path, init] of edits) {
      const res = await api(path, { ...init, cookie: cookieB, headers })
      expect(res.ok, `${init.method} ${path}`).toBe(true)
      const listId = path.startsWith(`/lists/${list.id}`) ? list.id : done.id
      expect(await a.changed()).toEqual({ type: 'changed', listId, by: CLIENT_B })
    }
    // Deleting the receipt frees the finished list again ("Dodaj račun").
    const { receiptId } = (
      await (await api(`/lists/${done.id}`, { cookie: cookieB })).json<{ list: ListDetail }>()
    ).list
    const removed = await api(`/receipts/${receiptId}`, {
      method: 'DELETE',
      cookie: cookieB,
      headers,
    })
    expect(removed.status).toBe(204)
    expect(await a.changed()).toEqual({ type: 'changed', listId: done.id, by: CLIENT_B })
  })

  it('sends nothing for a change that was refused', async () => {
    const done = await createList('Star', cookieA)
    await env.DB.prepare("UPDATE lists SET status = 'done', finished_at = ?2 WHERE id = ?1")
      .bind(done.id, new Date().toISOString())
      .run()
    const other = await createList('Nov', cookieA)
    const a = await connect(cookieA, CLIENT_A)

    expect(
      (
        await api(`/lists/${done.id}/items`, {
          method: 'POST',
          body: { name: 'X' },
          cookie: cookieB,
        })
      ).status,
    ).toBe(409)
    expect((await api(`/lists/${other.id}`, { method: 'DELETE', cookie: cookieB })).status).toBe(
      403,
    )
    expect(
      (
        await api(`/lists/${other.id}/items`, {
          method: 'POST',
          body: { name: '' },
          cookie: cookieB,
        })
      ).status,
    ).toBe(400)
    await addItem(other.id, 'Kruh', cookieB)
    // The first change the phone hears is the one that went through.
    expect((await a.changed()).listId).toBe(other.id)
    expect(a.queue.filter((raw) => raw.includes('"changed"'))).toEqual([])
  })

  it('leaves the sender unknown when the request has no valid client id', async () => {
    const a = await connect(cookieA, CLIENT_A)
    const list = await createList('Lidl', cookieB)
    expect((await a.changed()).by).toBeNull()
    await api(`/lists/${list.id}/items`, {
      method: 'POST',
      body: { name: 'Kruh' },
      cookie: cookieB,
      headers: { [CLIENT_ID_HEADER]: 'bad id!' },
    })
    expect((await a.changed()).by).toBeNull()
  })

  it('brings two phones the other one’s ticks (integration)', async () => {
    const list = await createList('Lidl', cookieA, CLIENT_A)
    const milk = await addItem(list.id, 'Mleko', cookieA, CLIENT_A)
    const a = await connect(cookieA, CLIENT_A)
    const b = await connect(cookieB, CLIENT_B)
    a.view(list.id)
    b.view(list.id)
    await a.presence({ [list.id]: ['A', 'B'] })

    // Bor ticks; Ana's phone hears it and reloads the list.
    await api(`/lists/${list.id}/items/${milk.id}`, {
      method: 'PATCH',
      body: { checked: true },
      cookie: cookieB,
      headers: { [CLIENT_ID_HEADER]: CLIENT_B },
    })
    expect(await a.changed()).toMatchObject({ listId: list.id, by: CLIENT_B })
    const reloaded = await api(`/lists/${list.id}`, { cookie: cookieA })
    const { list: detail } = await reloaded.json<{ list: { items: ListItem[] } }>()
    expect(detail.items[0]).toMatchObject({ name: 'Mleko', checkedBy: 'B' })
  })
})
