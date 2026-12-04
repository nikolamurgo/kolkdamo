import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ReceiptSummary } from '../../shared/schemas'
import { clampView } from '../lib/zoom'
import { compressPhoto, PhotoError, receiptPhotoUrl } from '../lib/photo'
import { fakeReceipt, mockApi, renderApp } from '../test/render'

// The browser test (jsdom) has no canvas, so compression is replaced by a ready JPEG.
vi.mock('../lib/photo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/photo')>()
  return { ...actual, compressPhoto: vi.fn() }
})

const compressed = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' })
const KEY = 'receipts/11111111-2222-4333-8444-555555555555.jpg'
let blobUrls = 0

beforeEach(() => {
  vi.mocked(compressPhoto).mockResolvedValue(compressed)
  blobUrls = 0
  URL.createObjectURL = vi.fn(() => `blob:photo-${++blobUrls}`)
  URL.revokeObjectURL = vi.fn()
})

afterEach(() => {
  vi.mocked(compressPhoto).mockReset()
})

const photoInput = () => screen.getByTestId('photo-input') as HTMLInputElement
const pickPhoto = (name = 'IMG_0001.HEIC') =>
  fireEvent.change(photoInput(), {
    target: { files: [new File(['x'], name, { type: 'image/heic' })] },
  })

async function fillExpense() {
  fireEvent.change(screen.getByLabelText('Znesek'), { target: { value: '12,40' } })
  fireEvent.change(screen.getByLabelText('Kje'), { target: { value: 'Tržnica' } })
}

async function openNewForm(options: Parameters<typeof mockApi>[0] = {}) {
  const api = mockApi(options)
  const view = renderApp('/receipts/new/manual')
  await screen.findByRole('heading', { name: 'Strošek brez računa' })
  return { ...api, ...view }
}

describe('Priloži fotografijo on a new expense', () => {
  it('compresses, uploads and saves the photo with the expense', async () => {
    const { calls, router } = await openNewForm()
    fireEvent.click(screen.getByRole('button', { name: /Priloži fotografijo/ }))
    pickPhoto()

    expect(await screen.findByText('Priložena')).toBeTruthy()
    const upload = calls.find((c) => c.path === '/api/uploads')!
    expect(upload.method).toBe('POST')
    expect(upload.body).toBe(compressed)
    const thumb = screen.getByRole('button', { name: 'Odpri fotografijo' }).querySelector('img')
    expect(thumb?.getAttribute('src')).toBe('blob:photo-1')

    await fillExpense()
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    const saved = calls.find((c) => c.path === '/api/receipts' && c.method === 'POST')
    expect(saved?.body).toMatchObject({ photoKey: expect.stringMatching(/^receipts\//) })
  })

  it('sends no photo when there is none', async () => {
    const { calls, router } = await openNewForm()
    await fillExpense()
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    const saved = calls.find((c) => c.path === '/api/receipts' && c.method === 'POST')
    expect(saved?.body).not.toHaveProperty('photoKey')
  })

  it('forgets a removed photo', async () => {
    const { calls, router } = await openNewForm()
    pickPhoto()
    await screen.findByText('Priložena')
    fireEvent.click(screen.getByRole('button', { name: 'Odstrani fotografijo' }))
    expect(screen.getByRole('button', { name: /Priloži fotografijo/ })).toBeTruthy()
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:photo-1')

    await fillExpense()
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    const saved = calls.find((c) => c.path === '/api/receipts' && c.method === 'POST')
    expect(saved?.body).not.toHaveProperty('photoKey')
  })

  it("can't be saved while the photo is uploading", async () => {
    let finish!: () => void
    const { calls } = await openNewForm({
      handler: ({ path }) =>
        path === '/api/uploads'
          ? new Promise((resolve) => {
              finish = () => resolve({ status: 201, body: { photoKey: KEY } })
            })
          : undefined,
    })
    pickPhoto()
    await fillExpense()
    const save = await screen.findByRole('button', { name: 'Nalagam fotografijo …' })
    expect((save as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByText('Nalagam …')).toBeTruthy()
    fireEvent.click(save)
    expect(calls.some((c) => c.path === '/api/receipts')).toBe(false)

    await act(async () => finish())
    expect(await screen.findByRole('button', { name: 'Shrani strošek' })).toHaveProperty(
      'disabled',
      false,
    )
  })

  it('offers to retry a failed upload, and saves only once it worked', async () => {
    let fail = true
    const { calls, router } = await openNewForm({
      handler: ({ path }) =>
        path === '/api/uploads' && fail
          ? { status: 500, body: { error: { code: 'internal' } } }
          : undefined,
    })
    pickPhoto()
    expect((await screen.findByRole('alert')).textContent).toBe('Fotografija se ni naložila.')

    await fillExpense()
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    expect(await screen.findByText(/Poskusi znova ali jo odstrani/)).toBeTruthy()
    expect(calls.some((c) => c.path === '/api/receipts')).toBe(false)

    fail = false
    fireEvent.click(screen.getByRole('button', { name: 'Poskusi znova' }))
    expect(await screen.findByText('Priložena')).toBeTruthy()
    // The original file is compressed again for the new try.
    expect(compressPhoto).toHaveBeenCalledTimes(2)
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
  })

  it.each([
    [new PhotoError('read'), 'Te datoteke ni mogoče odpreti kot fotografije.'],
    [new PhotoError('too_large'), 'Fotografija je prevelika (največ 2 MB).'],
  ])('explains a photo it cannot use (%s)', async (error, message) => {
    vi.mocked(compressPhoto).mockRejectedValue(error)
    const { calls } = await openNewForm()
    pickPhoto('document.pdf')
    expect((await screen.findByRole('alert')).textContent).toBe(message)
    expect(calls.some((c) => c.path === '/api/uploads')).toBe(false)
  })

  it('says when there is no connection for the upload', async () => {
    await openNewForm({
      handler: ({ path }) => {
        if (path === '/api/uploads') throw new TypeError('Failed to fetch')
        return undefined
      },
    })
    pickPhoto()
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Ni povezave. Fotografija se ni naložila.',
    )
  })

  it('keeps only the photo picked last', async () => {
    const answers: (() => void)[] = []
    let n = 0
    const { calls, router } = await openNewForm({
      handler: ({ path }) => {
        if (path !== '/api/uploads') return undefined
        const photoKey = `receipts/00000000-0000-4000-8000-00000000000${++n}.jpg`
        return new Promise((resolve) =>
          answers.push(() => resolve({ status: 201, body: { photoKey } })),
        )
      },
    })
    pickPhoto('first.jpg')
    await waitFor(() => expect(answers).toHaveLength(1))
    fireEvent.click(screen.getByRole('button', { name: 'Odstrani fotografijo' }))
    fireEvent.click(screen.getByRole('button', { name: /Priloži fotografijo/ }))
    pickPhoto('second.jpg')
    await waitFor(() => expect(answers).toHaveLength(2))
    // The second upload answers first, then the first one, which must be ignored.
    await act(async () => answers[1]!())
    await act(async () => answers[0]!())
    await screen.findByText('Priložena')
    await fillExpense()
    fireEvent.click(screen.getByRole('button', { name: 'Shrani strošek' }))
    await waitFor(() => expect(router.state.location.pathname).toBe('/'))
    const saved = calls.find((c) => c.path === '/api/receipts' && c.method === 'POST')
    expect(saved?.body).toMatchObject({
      photoKey: 'receipts/00000000-0000-4000-8000-000000000002.jpg',
    })
  })
})

function withPhoto(overrides: Partial<ReceiptSummary> = {}): ReceiptSummary {
  return {
    ...fakeReceipt(
      {
        source: 'manual',
        store: 'Lidl',
        description: null,
        date: '2026-11-28',
        payer: 'A',
        totalCents: 4280,
        items: [{ name: 'Lidl', priceCents: 4280, owner: 'S' }],
      },
      'A',
    ),
    ...overrides,
  }
}

describe('the photo of a saved receipt', () => {
  it('shows a thumbnail on the detail that opens full screen', async () => {
    const r = withPhoto()
    const api = mockApi({ receipts: [r] })
    api.setPhoto(r.id, KEY)
    renderApp(`/receipts/${r.id}`)
    const row = await screen.findByRole('button', { name: /Fotografija računa/ })
    expect(row.textContent).toContain('Izbriše se 30 dni po poravnavi')
    const url = receiptPhotoUrl(r.id, KEY)
    expect(url).toBe(`/api/receipts/${r.id}/photo?v=11111111-2222-4333-8444-555555555555`)
    expect(row.querySelector('img')?.getAttribute('src')).toBe(url)

    fireEvent.click(row)
    const viewer = screen.getByRole('dialog', { name: 'Fotografija računa' })
    expect(
      within(viewer).getByRole('img', { name: 'Fotografija računa' }).getAttribute('src'),
    ).toBe(url)
    expect(document.activeElement).toBe(within(viewer).getByRole('button', { name: 'Zapri' }))
    fireEvent.click(within(viewer).getByRole('button', { name: 'Zapri' }))
    expect(screen.queryByRole('dialog', { name: 'Fotografija računa' })).toBeNull()

    fireEvent.click(row)
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog', { name: 'Fotografija računa' })).toBeNull()
  })

  it('has no photo row without a photo', async () => {
    const r = withPhoto()
    mockApi({ receipts: [r] })
    renderApp(`/receipts/${r.id}`)
    await screen.findByTestId('receipt-total')
    expect(screen.queryByRole('button', { name: /Fotografija računa/ })).toBeNull()
  })

  it('keeps the photo when an edit leaves it alone', async () => {
    const r = withPhoto()
    const api = mockApi({ receipts: [r] })
    api.setPhoto(r.id, KEY)
    const { router } = renderApp(`/receipts/${r.id}/edit`)
    await screen.findByRole('heading', { name: 'Uredi strošek' })
    expect(screen.getByText('Priložena')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Kje'), { target: { value: 'Hofer' } })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani spremembe' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/receipts/${r.id}`))
    const patch = api.calls.find((c) => c.method === 'PATCH')
    expect(patch?.body).not.toHaveProperty('photoKey')
  })

  it('removes it with null', async () => {
    const r = withPhoto()
    const api = mockApi({ receipts: [r] })
    api.setPhoto(r.id, KEY)
    const { router } = renderApp(`/receipts/${r.id}/edit`)
    await screen.findByText('Priložena')
    fireEvent.click(screen.getByRole('button', { name: 'Odstrani fotografijo' }))
    fireEvent.click(screen.getByRole('button', { name: 'Shrani spremembe' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/receipts/${r.id}`))
    expect(api.calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({ photoKey: null })
    // The detail no longer shows it.
    await screen.findByTestId('receipt-total')
    expect(screen.queryByRole('button', { name: /Fotografija računa/ })).toBeNull()
  })

  it('replaces it with a new upload', async () => {
    const r = withPhoto()
    const api = mockApi({ receipts: [r] })
    api.setPhoto(r.id, KEY)
    const { router } = renderApp(`/receipts/${r.id}/edit`)
    await screen.findByText('Priložena')
    fireEvent.click(screen.getByRole('button', { name: 'Zamenjaj' }))
    pickPhoto()
    await waitFor(() => expect(api.uploads).toHaveLength(1))
    await screen.findByText('Priložena')
    fireEvent.click(screen.getByRole('button', { name: 'Shrani spremembe' }))
    await waitFor(() => expect(router.state.location.pathname).toBe(`/receipts/${r.id}`))
    expect(api.calls.find((c) => c.method === 'PATCH')?.body).toMatchObject({
      photoKey: api.uploads[0],
    })
  })

  it('says so when someone else changed the receipt meanwhile', async () => {
    const r = withPhoto()
    mockApi({
      receipts: [r],
      handler: ({ method }) =>
        method === 'PATCH'
          ? { status: 409, body: { error: { code: 'receipts_changed' } } }
          : undefined,
    })
    renderApp(`/receipts/${r.id}/edit`)
    await screen.findByRole('heading', { name: 'Uredi strošek' })
    fireEvent.click(screen.getByRole('button', { name: 'Shrani spremembe' }))
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Račun se je medtem spremenil. Odpri ga znova.',
    )
  })
})

describe('zooming the photo', () => {
  // A portrait photo on a phone screen: as wide as the screen, with dark bands above and below.
  const frame = { screen: { width: 390, height: 780 }, photo: { width: 390, height: 520 } }

  it('stays between fitting the screen and 4×', () => {
    expect(clampView({ scale: 0.5, x: 40, y: 40 }, frame)).toEqual({ scale: 1, x: 0, y: 0 })
    expect(clampView({ scale: 9, x: 0, y: 0 }, frame).scale).toBe(4)
  })

  it("can't be dragged past the photo's edges", () => {
    // At 2× the photo is 780 × 1040: 195 px wider than the screen on each side, 130 px taller.
    expect(clampView({ scale: 2, x: 500, y: -500 }, frame)).toEqual({ scale: 2, x: 195, y: -130 })
    expect(clampView({ scale: 2, x: 20, y: 30 }, frame)).toEqual({ scale: 2, x: 20, y: 30 })
  })

  it("doesn't move up or down while the zoomed photo still fits that way", () => {
    // At 1.25× it is 650 px tall, still inside the 780 px screen.
    expect(clampView({ scale: 1.25, x: 0, y: 80 }, frame)).toEqual({ scale: 1.25, x: 0, y: 0 })
  })
})
