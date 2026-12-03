import { env } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { todayIso } from '../src/shared/dates'
import { addDays, MAX_DUE_DAYS_AHEAD } from '../src/shared/lists'
import type { ListDetail, ListItem, ListSummary } from '../src/shared/schemas'
import { api, createUser, login } from './helpers'

let cookieA: string
let cookieB: string

beforeEach(async () => {
  await createUser('A', 'a@example.test', 'password-a', 'Ana')
  await createUser('B', 'b@example.test', 'password-b', 'Bor')
  cookieA = await login('a@example.test', 'password-a')
  cookieB = await login('b@example.test', 'password-b')
})

const TODAY = todayIso()

const errorCode = async (res: Response) =>
  (await res.json<{ error: { code: string } }>()).error.code

async function createList(body: unknown, cookie = cookieA) {
  const res = await api('/lists', { method: 'POST', body, cookie })
  expect(res.status).toBe(201)
  return (await res.json<{ list: ListSummary }>()).list
}

async function getList(id: string, cookie = cookieA) {
  const res = await api(`/lists/${id}`, { cookie })
  expect(res.status).toBe(200)
  return (await res.json<{ list: ListDetail }>()).list
}

async function activeLists(cookie = cookieA) {
  return (await (await api('/lists', { cookie })).json<{ lists: ListSummary[] }>()).lists
}

async function addItem(listId: string, body: unknown, cookie = cookieA) {
  const res = await api(`/lists/${listId}/items`, { method: 'POST', body, cookie })
  expect(res.status).toBe(201)
  return (await res.json<{ item: ListItem }>()).item
}

function patchItem(listId: string, itemId: string, body: unknown, cookie = cookieA) {
  return api(`/lists/${listId}/items/${itemId}`, { method: 'PATCH', body, cookie })
}

const finishRequest = (listId: string, cookie = cookieA) =>
  api(`/lists/${listId}/finish`, { method: 'POST', cookie })

async function finish(listId: string, cookie = cookieA) {
  const res = await finishRequest(listId, cookie)
  expect(res.status).toBe(200)
  return (await res.json<{ list: ListDetail }>()).list
}

describe('lists', () => {
  it('creates a list with a trimmed title and no due date', async () => {
    const list = await createList({ title: '  Lidl nakup  ' })
    expect(list).toMatchObject({
      title: 'Lidl nakup',
      dueDate: null,
      status: 'active',
      createdBy: 'A',
      finishedAt: null,
      itemCount: 0,
      checkedCount: 0,
    })
  })

  it('ignores a forged creator or status', async () => {
    const list = await createList(
      { title: 'Hofer', createdBy: 'A', status: 'done', id: 'mine' },
      cookieB,
    )
    expect(list.createdBy).toBe('B')
    expect(list.status).toBe('active')
    expect(list.id).not.toBe('mine')
  })

  it('takes a due date from today up to two years ahead', async () => {
    expect((await createList({ title: 'Danes', dueDate: TODAY })).dueDate).toBe(TODAY)
    const last = addDays(TODAY, MAX_DUE_DAYS_AHEAD)
    expect((await createList({ title: 'Daleč', dueDate: last })).dueDate).toBe(last)
  })

  it.each([
    ['yesterday', { title: 'X', dueDate: addDays(TODAY, -1) }],
    ['too far ahead', { title: 'X', dueDate: addDays(TODAY, MAX_DUE_DAYS_AHEAD + 1) }],
    ['not a date', { title: 'X', dueDate: '2026-02-30' }],
    ['an empty title', { title: '   ' }],
    ['a 61-character title', { title: 'x'.repeat(61) }],
    ['no body', null],
  ])('refuses %s', async (_, body) => {
    const res = await api('/lists', { method: 'POST', body, cookie: cookieA })
    expect(res.status).toBe(400)
    expect(await errorCode(res)).toBe('invalid_input')
  })

  it('shows the most urgent first, then lists without a due date, newest first', async () => {
    const later = await createList({ title: 'Kasneje', dueDate: addDays(TODAY, 5) })
    const none1 = await createList({ title: 'Brez 1' })
    const soon = await createList({ title: 'Kmalu', dueDate: addDays(TODAY, 1) }, cookieB)
    const none2 = await createList({ title: 'Brez 2' })
    expect((await activeLists()).map((l) => l.id)).toEqual([soon.id, later.id, none2.id, none1.id])
    // Both people see the same lists.
    expect((await activeLists(cookieB)).map((l) => l.id)).toEqual(
      (await activeLists()).map((l) => l.id),
    )
  })

  it('counts items and ticked items on the card', async () => {
    const list = await createList({ title: 'Lidl' })
    const milk = await addItem(list.id, { name: 'Mleko' })
    await addItem(list.id, { name: 'Kruh' })
    await addItem(list.id, { name: 'Jajca' })
    await patchItem(list.id, milk.id, { checked: true })
    const [card] = await activeLists()
    expect(card).toMatchObject({ itemCount: 3, checkedCount: 1 })
  })

  it('keeps finished lists apart', async () => {
    const list = await createList({ title: 'Mercator' })
    await createList({ title: 'Lidl' })
    await finish(list.id)
    expect((await activeLists()).map((l) => l.title)).toEqual(['Lidl'])
    const done = await (
      await api('/lists?status=done', { cookie: cookieA })
    ).json<{
      lists: ListSummary[]
    }>()
    expect(done.lists.map((l) => l.title)).toEqual(['Mercator'])
    expect(done.lists[0]!.finishedAt).not.toBeNull()
  })

  it('answers 400 for an unknown status and 404 for an unknown list', async () => {
    expect((await api('/lists?status=old', { cookie: cookieA })).status).toBe(400)
    expect((await api('/lists/nope', { cookie: cookieA })).status).toBe(404)
  })

  it('needs a session for everything', async () => {
    const list = await createList({ title: 'Lidl' })
    for (const [path, method] of [
      ['/lists', 'GET'],
      ['/lists', 'POST'],
      [`/lists/${list.id}`, 'GET'],
      [`/lists/${list.id}`, 'PATCH'],
      [`/lists/${list.id}`, 'DELETE'],
      [`/lists/${list.id}/items`, 'POST'],
    ] as const) {
      const res = await api(path, { method, body: method === 'GET' ? undefined : {} })
      expect(res.status).toBe(401)
    }
  })
})

describe('editing and deleting a list', () => {
  it('lets both people rename it and change or clear the due date', async () => {
    const list = await createList({ title: 'Lidl' })
    const res = await api(`/lists/${list.id}`, {
      method: 'PATCH',
      body: { title: 'Lidl in Hofer', dueDate: addDays(TODAY, 2) },
      cookie: cookieB,
    })
    expect(res.status).toBe(200)
    expect((await res.json<{ list: ListSummary }>()).list).toMatchObject({
      title: 'Lidl in Hofer',
      dueDate: addDays(TODAY, 2),
      createdBy: 'A',
    })
    await api(`/lists/${list.id}`, { method: 'PATCH', body: { dueDate: null }, cookie: cookieA })
    expect((await getList(list.id)).dueDate).toBeNull()
  })

  it('keeps a due date that has passed, but refuses setting a new one in the past', async () => {
    const list = await createList({ title: 'Lidl' })
    const past = addDays(TODAY, -3)
    await env.DB.prepare('UPDATE lists SET due_date = ?2 WHERE id = ?1').bind(list.id, past).run()
    const rename = await api(`/lists/${list.id}`, {
      method: 'PATCH',
      body: { title: 'Lidl 2', dueDate: past },
      cookie: cookieA,
    })
    expect(rename.status).toBe(200)
    expect((await getList(list.id)).dueDate).toBe(past)

    const back = await api(`/lists/${list.id}`, {
      method: 'PATCH',
      body: { dueDate: addDays(TODAY, -4) },
      cookie: cookieA,
    })
    expect(back.status).toBe(400)
  })

  it('refuses an empty change', async () => {
    const list = await createList({ title: 'Lidl' })
    const res = await api(`/lists/${list.id}`, { method: 'PATCH', body: {}, cookie: cookieA })
    expect(res.status).toBe(400)
  })

  it('lets only the creator delete it, with its items', async () => {
    const list = await createList({ title: 'Lidl' })
    await addItem(list.id, { name: 'Mleko' }, cookieB)
    const other = await api(`/lists/${list.id}`, { method: 'DELETE', cookie: cookieB })
    expect(other.status).toBe(403)
    expect(await errorCode(other)).toBe('forbidden')

    expect((await api(`/lists/${list.id}`, { method: 'DELETE', cookie: cookieA })).status).toBe(204)
    expect((await api(`/lists/${list.id}`, { cookie: cookieA })).status).toBe(404)
    const left = await env.DB.prepare('SELECT count(*) AS n FROM list_items').first<{ n: number }>()
    expect(left!.n).toBe(0)
  })

  it('leaves a finished list as it is', async () => {
    const list = await createList({ title: 'Lidl' })
    const item = await addItem(list.id, { name: 'Mleko' })
    await patchItem(list.id, item.id, { checked: true })
    await finish(list.id)
    const attempts = [
      api(`/lists/${list.id}`, { method: 'PATCH', body: { title: 'X' }, cookie: cookieA }),
      api(`/lists/${list.id}`, { method: 'DELETE', cookie: cookieA }),
      api(`/lists/${list.id}/items`, { method: 'POST', body: { name: 'Kruh' }, cookie: cookieA }),
      patchItem(list.id, item.id, { checked: false }),
      patchItem(list.id, item.id, { name: 'Kruh' }),
      api(`/lists/${list.id}/items/${item.id}`, { method: 'DELETE', cookie: cookieA }),
      finishRequest(list.id, cookieB),
    ]
    for (const res of await Promise.all(attempts)) {
      expect(res.status).toBe(409)
      expect(await errorCode(res)).toBe('list_done')
    }
    const after = await getList(list.id)
    expect(after.title).toBe('Lidl')
    expect(after.items).toHaveLength(1)
    expect(after.items[0]).toMatchObject({ name: 'Mleko', checkedBy: 'A' })
  })
})

describe('finishing a list', () => {
  it('finishes the list, keeps what was bought and removes the rest', async () => {
    const list = await createList({ title: 'Lidl nakup' })
    const milk = await addItem(list.id, { name: 'Mleko' })
    await addItem(list.id, { name: 'Kava mleta' })
    const bread = await addItem(list.id, { name: 'Kruh' }, cookieB)
    await patchItem(list.id, milk.id, { checked: true })
    await patchItem(list.id, bread.id, { checked: true }, cookieB)

    const done = await finish(list.id)
    expect(done).toMatchObject({
      status: 'done',
      itemCount: 2,
      checkedCount: 2,
      receiptId: null,
    })
    expect(Date.parse(done.finishedAt!)).not.toBeNaN()
    expect(done.items.map((i) => [i.name, i.checkedBy])).toEqual(
      expect.arrayContaining([
        ['Mleko', 'A'],
        ['Kruh', 'B'],
      ]),
    )
    expect(done.items).toHaveLength(2)
    expect(await getList(list.id, cookieB)).toEqual(done)
    const left = await env.DB.prepare('SELECT count(*) AS n FROM list_items WHERE list_id = ?1')
      .bind(list.id)
      .first<{ n: number }>()
    expect(left!.n).toBe(2)
  })

  it('lets either person finish, not only the creator', async () => {
    const list = await createList({ title: 'Hofer' })
    expect((await finish(list.id, cookieB)).status).toBe('done')
  })

  it('finishes a list where nothing (or nothing at all) was bought', async () => {
    const empty = await createList({ title: 'Prazen' })
    expect((await finish(empty.id)).items).toEqual([])
    const unbought = await createList({ title: 'Nič kupljeno' })
    await addItem(unbought.id, { name: 'Mleko' })
    const done = await finish(unbought.id)
    expect(done).toMatchObject({ status: 'done', itemCount: 0, items: [] })
  })

  it('moves it to the finished lists, the latest first', async () => {
    const first = await createList({ title: 'Prvi' })
    const second = await createList({ title: 'Drugi' })
    await createList({ title: 'Še aktiven' })
    await finish(first.id)
    await finish(second.id)
    expect((await activeLists()).map((l) => l.title)).toEqual(['Še aktiven'])
    const res = await api('/lists?status=done', { cookie: cookieB })
    const { lists } = await res.json<{ lists: ListSummary[] }>()
    expect(lists.map((l) => l.title)).toEqual(['Drugi', 'Prvi'])
  })

  it('finishes only once when both phones tap at the same time', async () => {
    const list = await createList({ title: 'Lidl' })
    const milk = await addItem(list.id, { name: 'Mleko' })
    await patchItem(list.id, milk.id, { checked: true })
    const answers = await Promise.all([finishRequest(list.id), finishRequest(list.id, cookieB)])
    expect(answers.map((r) => r.status).sort()).toEqual([200, 409])
    const after = await getList(list.id)
    expect(after.items.map((i) => i.name)).toEqual(['Mleko'])
  })

  it('answers 404 for an unknown list and 401 without a session', async () => {
    const missing = await finishRequest('missing')
    expect(missing.status).toBe(404)
    expect(await errorCode(missing)).toBe('not_found')
    const list = await createList({ title: 'Lidl' })
    expect((await api(`/lists/${list.id}/finish`, { method: 'POST' })).status).toBe(401)
    expect((await getList(list.id)).status).toBe('active')
  })
})

describe('items', () => {
  it('adds an item as 1 kos by default, marked with who added it', async () => {
    const list = await createList({ title: 'Lidl' })
    const item = await addItem(list.id, { name: ' Mleko 3,5% ' }, cookieB)
    expect(item).toMatchObject({
      name: 'Mleko 3,5%',
      quantity: 1,
      unit: 'kos',
      addedBy: 'B',
      checkedBy: null,
      checkedAt: null,
      position: 0,
    })
  })

  it.each([
    [{ name: 'Banane', quantity: 0.5, unit: 'kg' }, 0.5, 'kg'],
    [{ name: 'Piščanec', quantity: 500, unit: 'g' }, 500, 'g'],
    [{ name: 'Mleko', quantity: 1.5, unit: 'l' }, 1.5, 'l'],
    [{ name: 'Papir', quantity: 2, unit: 'pak.' }, 2, 'pak.'],
    [{ name: 'Sir', quantity: 0.1234, unit: 'kg' }, 0.123, 'kg'],
    [{ name: 'Veliko', quantity: 9999, unit: 'kos' }, 9999, 'kos'],
  ])('keeps %j as %d %s', async (body, quantity, unit) => {
    const list = await createList({ title: 'Lidl' })
    expect(await addItem(list.id, body)).toMatchObject({ quantity, unit })
  })

  it.each([
    ['no name', { name: '  ' }],
    ['an 81-character name', { name: 'x'.repeat(81) }],
    ['zero', { name: 'X', quantity: 0 }],
    ['a negative amount', { name: 'X', quantity: -1 }],
    ['an amount that rounds to zero', { name: 'X', quantity: 0.0004 }],
    ['more than 9999', { name: 'X', quantity: 10000 }],
    ['an amount as text', { name: 'X', quantity: '2' }],
    ['an unknown unit', { name: 'X', unit: 'ml' }],
  ])('refuses %s', async (_, body) => {
    const list = await createList({ title: 'Lidl' })
    const res = await api(`/lists/${list.id}/items`, { method: 'POST', body, cookie: cookieA })
    expect(res.status).toBe(400)
  })

  it('answers 404 for items of an unknown list', async () => {
    const res = await api('/lists/nope/items', {
      method: 'POST',
      body: { name: 'Mleko' },
      cookie: cookieA,
    })
    expect(res.status).toBe(404)
  })

  it('puts new items at the end, also when both add at once', async () => {
    const list = await createList({ title: 'Lidl' })
    await Promise.all([
      addItem(list.id, { name: 'Mleko' }),
      addItem(list.id, { name: 'Kruh' }, cookieB),
      addItem(list.id, { name: 'Jajca' }),
    ])
    const positions = (await getList(list.id)).items.map((i) => i.position)
    expect(positions).toEqual([0, 1, 2])
  })

  it('ticks an item for the person who ticked it, and unticks it', async () => {
    const list = await createList({ title: 'Lidl' })
    const item = await addItem(list.id, { name: 'Mleko' })
    const ticked = await (
      await patchItem(list.id, item.id, { checked: true }, cookieB)
    ).json<{
      item: ListItem
    }>()
    expect(ticked.item.checkedBy).toBe('B')
    expect(ticked.item.checkedAt).not.toBeNull()

    // The other person ticking it too doesn't take it over.
    const again = await (
      await patchItem(list.id, item.id, { checked: true })
    ).json<{
      item: ListItem
    }>()
    expect(again.item).toMatchObject({ checkedBy: 'B', checkedAt: ticked.item.checkedAt })

    const unticked = await (
      await patchItem(list.id, item.id, { checked: false })
    ).json<{
      item: ListItem
    }>()
    expect(unticked.item).toMatchObject({ checkedBy: null, checkedAt: null })
  })

  it('orders items to buy as added, then the basket with the latest tick first', async () => {
    const list = await createList({ title: 'Lidl' })
    const names = ['Mleko', 'Kruh', 'Banane', 'Jajca', 'Kava']
    const items: ListItem[] = []
    for (const name of names) items.push(await addItem(list.id, { name }))
    const tick = async (i: number) => {
      await patchItem(list.id, items[i]!.id, { checked: true })
      await new Promise((r) => setTimeout(r, 5))
    }
    await tick(3) // Jajca
    await tick(0) // Mleko
    await tick(4) // Kava
    expect((await getList(list.id)).items.map((i) => i.name)).toEqual([
      'Kruh',
      'Banane',
      'Kava',
      'Mleko',
      'Jajca',
    ])
    // Unticked, Mleko goes back to its place at the top.
    await patchItem(list.id, items[0]!.id, { checked: false })
    expect((await getList(list.id)).items.map((i) => i.name)).toEqual([
      'Mleko',
      'Kruh',
      'Banane',
      'Kava',
      'Jajca',
    ])
  })

  it('lets either person edit an item, keeping its tick', async () => {
    const list = await createList({ title: 'Lidl' })
    const item = await addItem(list.id, { name: 'Banane' })
    await patchItem(list.id, item.id, { checked: true })
    const res = await patchItem(
      list.id,
      item.id,
      { name: 'Banane bio', quantity: 1.5, unit: 'kg' },
      cookieB,
    )
    expect(res.status).toBe(200)
    expect((await res.json<{ item: ListItem }>()).item).toMatchObject({
      name: 'Banane bio',
      quantity: 1.5,
      unit: 'kg',
      addedBy: 'A',
      checkedBy: 'A',
    })
  })

  it('refuses an empty or broken change', async () => {
    const list = await createList({ title: 'Lidl' })
    const item = await addItem(list.id, { name: 'Mleko' })
    for (const body of [{}, { checked: 'yes' }, { quantity: 0 }, { unit: 'ml' }, { name: '' }]) {
      expect((await patchItem(list.id, item.id, body)).status).toBe(400)
    }
  })

  it("doesn't reach an item through another list", async () => {
    const lidl = await createList({ title: 'Lidl' })
    const hofer = await createList({ title: 'Hofer' })
    const item = await addItem(lidl.id, { name: 'Mleko' })
    expect((await patchItem(hofer.id, item.id, { checked: true })).status).toBe(404)
    const del = await api(`/lists/${hofer.id}/items/${item.id}`, {
      method: 'DELETE',
      cookie: cookieA,
    })
    expect(del.status).toBe(404)
    expect((await getList(lidl.id)).items).toHaveLength(1)
  })

  it('deletes an item for either person', async () => {
    const list = await createList({ title: 'Lidl' })
    const item = await addItem(list.id, { name: 'Mleko' })
    await addItem(list.id, { name: 'Kruh' })
    const res = await api(`/lists/${list.id}/items/${item.id}`, {
      method: 'DELETE',
      cookie: cookieB,
    })
    expect(res.status).toBe(204)
    expect((await getList(list.id)).items.map((i) => i.name)).toEqual(['Kruh'])
    expect((await patchItem(list.id, item.id, { checked: true })).status).toBe(404)
  })
})
