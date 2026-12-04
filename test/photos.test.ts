import { env, exports } from 'cloudflare:workers'
import { beforeEach, describe, expect, it } from 'vitest'
import { todayIso } from '../src/shared/dates'
import { MAX_PHOTO_BYTES } from '../src/shared/photos'
import type { CreateReceiptInput, ReceiptDetail, ReceiptSummary } from '../src/shared/schemas'
import { api, createUser, login, ORIGIN } from './helpers'

let cookieA: string
let cookieB: string

beforeEach(async () => {
  // R2 keeps its objects for the whole file; each test starts from an empty bucket.
  const { objects } = await env.PHOTOS.list()
  if (objects.length > 0) await env.PHOTOS.delete(objects.map((o) => o.key))
  await createUser('A', 'a@example.test', 'password-a', 'Ana')
  await createUser('B', 'b@example.test', 'password-b', 'Bor')
  cookieA = await login('a@example.test', 'password-a')
  cookieB = await login('b@example.test', 'password-b')
})

/** A tiny stand-in for a JPEG: the right first bytes, then `size` bytes in all. */
function jpeg(size = 1000, fill = 7): Uint8Array {
  const bytes = new Uint8Array(size).fill(fill)
  bytes.set([0xff, 0xd8, 0xff, 0xe0])
  return bytes
}

function upload(
  body: BodyInit | null,
  init: { cookie?: string; type?: string | null; origin?: string | null } = {},
) {
  const headers = new Headers()
  if (init.type !== null) headers.set('Content-Type', init.type ?? 'image/jpeg')
  if (init.cookie !== undefined) headers.set('Cookie', init.cookie)
  if (init.origin !== null) headers.set('Origin', init.origin ?? ORIGIN)
  return exports.default.fetch(`${ORIGIN}/api/uploads`, { method: 'POST', headers, body })
}

async function uploadOk(cookie = cookieA, bytes = jpeg()) {
  const res = await upload(bytes, { cookie })
  expect(res.status).toBe(201)
  return (await res.json<{ photoKey: string }>()).photoKey
}

const errorCode = async (res: Response) =>
  (await res.json<{ error: { code: string } }>()).error.code

function expense(overrides: Partial<CreateReceiptInput> = {}): CreateReceiptInput {
  return {
    source: 'manual',
    store: 'Tržnica',
    description: null,
    date: todayIso(),
    payer: 'A',
    totalCents: 1240,
    items: [{ name: 'Tržnica', priceCents: 1240, owner: 'S' }],
    ...overrides,
  }
}

async function createReceipt(body: CreateReceiptInput, cookie = cookieA) {
  const res = await api('/receipts', { method: 'POST', body, cookie })
  expect(res.status).toBe(201)
  return (await res.json<{ receipt: ReceiptSummary }>()).receipt
}

async function uploadRow(key: string) {
  return env.DB.prepare('SELECT created_by, used FROM uploads WHERE key = ?')
    .bind(key)
    .first<{ created_by: string; used: number }>()
}

async function photoKeyOf(id: string) {
  const res = await api(`/receipts/${id}`, { cookie: cookieA })
  return (await res.json<{ receipt: ReceiptDetail }>()).receipt.photoKey
}

describe('POST /api/uploads', () => {
  it('stores the JPEG in R2 and tracks it as an unused upload', async () => {
    const bytes = jpeg(5000)
    const key = await uploadOk(cookieA, bytes)
    expect(key).toMatch(/^receipts\/[0-9a-f-]{36}\.jpg$/)

    const object = await env.PHOTOS.get(key)
    expect(new Uint8Array(await object!.arrayBuffer())).toEqual(bytes)
    expect(object!.httpMetadata?.contentType).toBe('image/jpeg')
    // Until a receipt takes it, it is an orphan for the daily cleanup.
    expect(await uploadRow(key)).toEqual({ created_by: 'A', used: 0 })
  })

  it('accepts a photo of exactly 2 MB', async () => {
    await uploadOk(cookieA, jpeg(MAX_PHOTO_BYTES))
  })

  it('refuses a photo over 2 MB, and stores nothing', async () => {
    const res = await upload(jpeg(MAX_PHOTO_BYTES + 1), { cookie: cookieA })
    expect(res.status).toBe(413)
    expect(await errorCode(res)).toBe('photo_too_large')
    expect((await env.PHOTOS.list()).objects).toHaveLength(0)
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM uploads').first('n')).toBe(0)
  })

  it('refuses a body larger than it says it is', async () => {
    // A streamed body has no Content-Length, so only the real size can be checked.
    const big = jpeg(MAX_PHOTO_BYTES + 10)
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(big)
        controller.close()
      },
    })
    const res = await upload(stream, { cookie: cookieA })
    expect(res.status).toBe(413)
  })

  it.each([
    ['image/png', jpeg()],
    ['image/heic', jpeg()],
    ['application/pdf', jpeg()],
    ['text/html', jpeg()],
  ])('refuses %s', async (type, bytes) => {
    const res = await upload(bytes, { cookie: cookieA, type })
    expect(res.status).toBe(415)
    expect(await errorCode(res)).toBe('photo_type')
  })

  it('refuses a body with no type', async () => {
    const res = await upload(jpeg(), { cookie: cookieA, type: null })
    expect(res.status).toBe(415)
  })

  it('refuses something that only claims to be a JPEG', async () => {
    const res = await upload(new TextEncoder().encode('<script>alert(1)</script>'), {
      cookie: cookieA,
    })
    expect(res.status).toBe(415)
    expect(await errorCode(res)).toBe('photo_type')
    const empty = await upload(new Uint8Array(0), { cookie: cookieA })
    expect(empty.status).toBe(415)
  })

  it('needs a session', async () => {
    const res = await upload(jpeg())
    expect(res.status).toBe(401)
    expect((await env.PHOTOS.list()).objects).toHaveLength(0)
  })

  it('needs the app origin', async () => {
    const res = await upload(jpeg(), { cookie: cookieA, origin: 'https://evil.test' })
    expect(res.status).toBe(403)
    const none = await upload(jpeg(), { cookie: cookieA, origin: null })
    expect(none.status).toBe(403)
  })
})

describe('a receipt with a photo', () => {
  it('takes the upload when saved, and the detail shows it', async () => {
    const key = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: key }))
    expect(await uploadRow(key)).toMatchObject({ used: 1 })
    expect(await photoKeyOf(receipt.id)).toBe(key)
  })

  it('is fine without a photo', async () => {
    const receipt = await createReceipt(expense())
    expect(await photoKeyOf(receipt.id)).toBeNull()
  })

  it("refuses the other person's upload", async () => {
    const key = await uploadOk(cookieB)
    const res = await api('/receipts', {
      method: 'POST',
      body: expense({ photoKey: key }),
      cookie: cookieA,
    })
    expect(res.status).toBe(400)
    expect(await uploadRow(key)).toMatchObject({ used: 0 })
  })

  it('refuses a photo another receipt already has', async () => {
    const key = await uploadOk()
    await createReceipt(expense({ photoKey: key }))
    const res = await api('/receipts', {
      method: 'POST',
      body: expense({ photoKey: key }),
      cookie: cookieA,
    })
    expect(res.status).toBe(400)
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM receipts').first('n')).toBe(1)
  })

  it('refuses a key that was never uploaded, or is not a photo key', async () => {
    for (const photoKey of [
      'receipts/00000000-0000-4000-8000-000000000000.jpg',
      'receipts/../secrets.jpg',
      'other/00000000-0000-4000-8000-000000000000.jpg',
      '',
    ]) {
      const res = await api('/receipts', {
        method: 'POST',
        body: expense({ photoKey }),
        cookie: cookieA,
      })
      expect(res.status, photoKey).toBe(400)
    }
    expect(await env.DB.prepare('SELECT COUNT(*) AS n FROM receipts').first('n')).toBe(0)
  })
})

describe('GET /api/receipts/:id/photo', () => {
  it('streams the photo to both people', async () => {
    const bytes = jpeg(3000, 42)
    const key = await uploadOk(cookieA, bytes)
    const receipt = await createReceipt(expense({ photoKey: key }))

    for (const cookie of [cookieA, cookieB]) {
      const res = await api(`/receipts/${receipt.id}/photo`, { cookie })
      expect(res.status).toBe(200)
      expect(res.headers.get('Content-Type')).toBe('image/jpeg')
      expect(res.headers.get('Cache-Control')).toBe('private, max-age=604800')
      expect(res.headers.get('X-Content-Type-Options')).toBe('nosniff')
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(bytes)
    }
  })

  it('is blocked without a session', async () => {
    const key = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: key }))
    const res = await api(`/receipts/${receipt.id}/photo`)
    expect(res.status).toBe(401)
    const stale = await api(`/receipts/${receipt.id}/photo`, { cookie: 'kd_session=nope' })
    expect(stale.status).toBe(401)
  })

  it('answers 304 when the cached copy is current', async () => {
    const key = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: key }))
    const first = await api(`/receipts/${receipt.id}/photo`, { cookie: cookieA })
    const etag = first.headers.get('ETag')!
    expect(etag).toBeTruthy()
    await first.arrayBuffer()
    const again = await api(`/receipts/${receipt.id}/photo`, {
      cookie: cookieA,
      headers: { 'If-None-Match': etag },
    })
    expect(again.status).toBe(304)
  })

  it('is 404 for a receipt without a photo, or no receipt', async () => {
    const receipt = await createReceipt(expense())
    expect((await api(`/receipts/${receipt.id}/photo`, { cookie: cookieA })).status).toBe(404)
    expect((await api('/receipts/nope/photo', { cookie: cookieA })).status).toBe(404)
  })

  it('cannot reach an upload that no receipt has', async () => {
    // Uploads are only ever served through a receipt.
    const key = await uploadOk()
    const res = await api(`/uploads/${encodeURIComponent(key)}`, { cookie: cookieA })
    expect(res.status).toBe(404)
  })
})

describe('changing the photo of an open receipt', () => {
  async function patch(id: string, body: CreateReceiptInput, cookie = cookieA) {
    return api(`/receipts/${id}`, { method: 'PATCH', body, cookie })
  }

  it('keeps the photo when the edit leaves it out', async () => {
    const key = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: key }))
    const res = await patch(receipt.id, expense({ store: 'Lidl' }))
    expect(res.status).toBe(200)
    expect(await photoKeyOf(receipt.id)).toBe(key)
    expect(await env.PHOTOS.head(key)).not.toBeNull()
  })

  it('replaces it, deleting the old photo at once', async () => {
    const old = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: old }))
    const next = await uploadOk()
    expect((await patch(receipt.id, expense({ photoKey: next }))).status).toBe(200)

    expect(await photoKeyOf(receipt.id)).toBe(next)
    expect(await uploadRow(next)).toMatchObject({ used: 1 })
    expect(await env.PHOTOS.head(old)).toBeNull()
    expect(await uploadRow(old)).toBeNull()
  })

  it('removes it, deleting the photo at once', async () => {
    const key = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: key }))
    expect((await patch(receipt.id, expense({ photoKey: null }))).status).toBe(200)
    expect(await photoKeyOf(receipt.id)).toBeNull()
    expect(await env.PHOTOS.head(key)).toBeNull()
    expect(await uploadRow(key)).toBeNull()
  })

  it('adds one to a receipt saved without', async () => {
    const receipt = await createReceipt(expense())
    const key = await uploadOk(cookieB)
    // The other person may do it too; it marks the receipt as edited.
    const res = await patch(receipt.id, expense({ photoKey: key }), cookieB)
    expect(res.status).toBe(200)
    expect((await res.json<{ receipt: ReceiptSummary }>()).receipt.editedBy).toBe('B')
    expect(await photoKeyOf(receipt.id)).toBe(key)
  })

  it("refuses an upload that isn't free, and changes nothing", async () => {
    const first = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: first }))
    const other = await createReceipt(expense({ photoKey: await uploadOk() }))
    const otherKey = await photoKeyOf(other.id)
    const res = await patch(receipt.id, expense({ store: 'Lidl', photoKey: otherKey }))
    expect(res.status).toBe(400)
    expect(await photoKeyOf(receipt.id)).toBe(first)
    expect(await env.PHOTOS.head(first)).not.toBeNull()
  })

  it('cannot change the photo of a settled receipt', async () => {
    const key = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: key }))
    await api(`/receipts/${receipt.id}/settle`, { method: 'POST', cookie: cookieA })
    const res = await patch(receipt.id, expense({ photoKey: null }))
    expect(res.status).toBe(409)
    expect(await photoKeyOf(receipt.id)).toBe(key)
    expect(await env.PHOTOS.head(key)).not.toBeNull()
  })
})

describe('deleting a receipt with a photo', () => {
  it('deletes the photo from R2 at once', async () => {
    const key = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: key }))
    const res = await api(`/receipts/${receipt.id}`, { method: 'DELETE', cookie: cookieA })
    expect(res.status).toBe(204)
    expect(await env.PHOTOS.head(key)).toBeNull()
    expect(await uploadRow(key)).toBeNull()
  })

  it('keeps the photo when the delete is refused', async () => {
    const key = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: key }))
    const res = await api(`/receipts/${receipt.id}`, { method: 'DELETE', cookie: cookieB })
    expect(res.status).toBe(403)
    expect(await env.PHOTOS.head(key)).not.toBeNull()
    expect(await uploadRow(key)).toMatchObject({ used: 1 })
  })

  it('leaves other photos alone', async () => {
    const kept = await uploadOk()
    await createReceipt(expense({ photoKey: kept }))
    const orphan = await uploadOk()
    const receipt = await createReceipt(expense({ photoKey: await uploadOk() }))
    await api(`/receipts/${receipt.id}`, { method: 'DELETE', cookie: cookieA })
    expect(await env.PHOTOS.head(kept)).not.toBeNull()
    expect(await env.PHOTOS.head(orphan)).not.toBeNull()
    expect(await uploadRow(orphan)).toMatchObject({ used: 0 })
  })
})
