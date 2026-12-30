import { act, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CreateReceiptInput } from '../../shared/schemas'
import { compressPhoto, PhotoError } from '../lib/photo'
import {
  FAKE_DRAFT,
  fakeList,
  fakeReceipt,
  mockApi,
  renderApp,
  TEST_PARTNER,
  TEST_USER,
} from '../test/render'

// The browser test (jsdom) has no canvas, so compression is replaced by a ready JPEG.
vi.mock('../lib/photo', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/photo')>()
  return { ...actual, compressPhoto: vi.fn() }
})

const compressed = new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xe0])], { type: 'image/jpeg' })

beforeEach(() => {
  vi.mocked(compressPhoto).mockResolvedValue(compressed)
  URL.createObjectURL = vi.fn(() => 'blob:receipt')
  URL.revokeObjectURL = vi.fn()
})
afterEach(() => {
  vi.mocked(compressPhoto).mockReset()
})

type Options = Parameters<typeof mockApi>[0]
type Handler = NonNullable<NonNullable<Options>['handler']>

const pick = (input: string) =>
  fireEvent.change(screen.getByTestId(input), {
    target: { files: [new File(['x'], 'IMG_0001.HEIC', { type: 'image/heic' })] },
  })

/** Picks a photo in the "+" sheet. */
async function scan(options: Options = {}, input = 'camera-input') {
  const api = mockApi(options)
  const view = renderApp('/')
  fireEvent.click(await screen.findByRole('button', { name: 'Dodaj račun' }))
  await screen.findByRole('dialog', { name: 'Dodaj račun' })
  pick(input)
  return { ...api, ...view }
}

async function review(options: Options = {}) {
  const view = await scan(options)
  await screen.findByRole('heading', { name: 'Pregled računa' })
  return view
}

const button = (name: string | RegExp) => screen.getByRole('button', { name })
const pressed = (name: string) => button(name).getAttribute('aria-pressed') === 'true'
const saved = (calls: { path: string; method: string; body: unknown }[]) =>
  calls.find((c) => c.path === '/api/receipts' && c.method === 'POST')?.body as
    CreateReceiptInput | undefined
const owed = () => screen.getByTestId('review-owed').textContent?.replace(/\s/g, ' ')
const path = (view: { router: { state: { location: { pathname: string } } } }) =>
  view.router.state.location.pathname

/** Opens an item, fills in the sheet and saves it. */
async function editItem(open: string, values: { name?: string; price?: string }) {
  fireEvent.click(button(open))
  const dialog = await screen.findByRole('dialog')
  if (values.name !== undefined) {
    fireEvent.change(within(dialog).getByLabelText('Ime'), { target: { value: values.name } })
  }
  if (values.price !== undefined) {
    fireEvent.change(within(dialog).getByLabelText(/Cena|Popust/), {
      target: { value: values.price },
    })
  }
  fireEvent.click(within(dialog).getByRole('button', { name: /^(Shrani|Dodaj)$/ }))
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
}

const ocrFails = (status: number, code: string): Handler => {
  return ({ path }) => (path === '/api/ocr' ? { status, body: { error: { code } } } : undefined)
}

describe('Branje računa', () => {
  it('opens the camera for a photo, and the library for attaching one', async () => {
    mockApi()
    renderApp('/')
    fireEvent.click(await screen.findByRole('button', { name: 'Dodaj račun' }))
    await screen.findByRole('dialog', { name: 'Dodaj račun' })
    const camera = screen.getByTestId('camera-input')
    const library = screen.getByTestId('library-input')
    expect(camera.getAttribute('capture')).toBe('environment')
    expect(library.hasAttribute('capture')).toBe(false)

    const clicked: string[] = []
    camera.addEventListener('click', () => clicked.push('camera'))
    library.addEventListener('click', () => clicked.push('library'))
    fireEvent.click(button(/Fotografiraj račun/))
    fireEvent.click(button(/Priloži fotografijo/))
    expect(clicked).toEqual(['camera', 'library'])
  })

  it('uploads and reads the photo, shows the progress and opens the review', async () => {
    let answer = (): void => {}
    const wait = new Promise<void>((resolve) => (answer = resolve))
    const view = await scan({
      handler: async ({ path }) => {
        if (path === '/api/ocr') await wait
        return undefined
      },
    })
    expect(await screen.findByText('Fotografija naložena')).toBeTruthy()
    expect(path(view)).toBe('/receipts/new/scan')
    expect(screen.getByRole('heading', { name: 'Berem račun …' })).toBeTruthy()
    expect(screen.getByText(/Prepoznavam/).closest('li')?.dataset.step).toBe('active')
    const [key] = view.uploads
    expect(view.calls.find((c) => c.path === '/api/ocr')?.body).toEqual({ photoKey: key })

    await act(async () => answer())
    await screen.findByRole('heading', { name: 'Pregled računa' })
    expect(path(view)).toBe('/receipts/new/review')
  })

  it('offers the manual form with the photo attached when reading does not work', async () => {
    const { calls, uploads, ...view } = await scan({ handler: ocrFails(503, 'ocr_unavailable') })
    expect((await screen.findByRole('alert')).textContent).toContain('Branje trenutno ne deluje')
    fireEvent.click(button('Vnesi ročno'))
    await screen.findByRole('heading', { name: 'Strošek brez računa' })
    expect(screen.getByText('Priložena')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Znesek'), { target: { value: '12,40' } })
    fireEvent.change(screen.getByLabelText('Kje'), { target: { value: 'Tržnica' } })
    fireEvent.click(button('Shrani strošek'))
    await waitFor(() => expect(path(view)).toBe('/'))
    expect(saved(calls)).toMatchObject({ source: 'manual', photoKey: uploads[0] })
    expect(uploads).toHaveLength(1)
  })

  it('tries again without uploading the photo twice', async () => {
    let failed = false
    const { uploads } = await scan({
      handler: (req) => {
        if (req.path !== '/api/ocr' || failed) return undefined
        failed = true
        return { status: 422, body: { error: { code: 'ocr_unreadable' } } }
      },
    })
    fireEvent.click(await screen.findByRole('button', { name: 'Poskusi znova' }))
    await screen.findByRole('heading', { name: 'Pregled računa' })
    expect(uploads).toHaveLength(1)
  })

  it('counts a photo without items as not read', async () => {
    await scan({ draft: { ...FAKE_DRAFT, items: [], warnings: ['no_items'] } })
    expect((await screen.findByRole('alert')).textContent).toContain('nismo našli artiklov')
  })

  it('asks for another file when this one is not a photo', async () => {
    vi.mocked(compressPhoto).mockRejectedValueOnce(new PhotoError('read'))
    await scan({}, 'library-input')
    expect((await screen.findByRole('alert')).textContent).toContain(
      'Te datoteke ni mogoče odpreti',
    )
    expect(button('Izberi drugo fotografijo')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Poskusi znova' })).toBeNull()
    pick('library-input')
    await screen.findByRole('heading', { name: 'Pregled računa' })
  })

  it.each(['/receipts/new/scan', '/receipts/new/review'])(
    'goes home when %s is opened without a photo',
    async (url) => {
      mockApi()
      const view = renderApp(url)
      await screen.findByRole('button', { name: 'Dodaj račun' })
      expect(path(view)).toBe('/')
    },
  )
})

describe('Pregled računa', () => {
  it('starts with what was read, paid by me and all shared', async () => {
    await review()
    expect((screen.getByLabelText('Trgovina') as HTMLInputElement).value).toBe('Lidl')
    expect(button(/^Datum: 29\. 11\. 2026/)).toBeTruthy()
    expect((screen.getByRole('radio', { name: 'Ana' }) as HTMLInputElement).checked).toBe(true)
    expect(screen.getAllByTestId('review-item')).toHaveLength(3)
    expect(screen.getByText(/vklj\. popust/).textContent).toMatch(/0,50/)
    expect(['Mleko', 'Šampon', 'Jajca'].every((n) => pressed(`${n}: skupno`))).toBe(true)
    expect(screen.getByText('Vsota se ujema z »ZA PLAČILO« na računu')).toBeTruthy()
    expect(owed()).toBe('4,24 €')
  })

  it('assigns items, one by one or all at once, and works out the debt', async () => {
    await review()
    fireEvent.click(button('Šampon: Bor'))
    fireEvent.click(button('Jajca: Ana'))
    expect(owed()).toBe('3,68 €')
    fireEvent.click(screen.getByRole('radio', { name: 'Bor' }))
    expect(owed()).toBe('4,79 €')
    expect(screen.getByText('Dolguješ Boru')).toBeTruthy()

    fireEvent.click(button('Vse označi kot: Ana'))
    expect(owed()).toBe('8,47 €')
    fireEvent.click(button('Vse označi kot: Bor'))
    expect(owed()).toBe('0,00 €')
  })

  it('saves the receipt with its photo, items and owners', async () => {
    const { calls, uploads, receipts, ...view } = await review()
    fireEvent.click(button('Šampon: Bor'))
    fireEvent.click(button('Shrani račun'))
    await waitFor(() => expect(path(view)).toBe('/'))
    expect(saved(calls)).toEqual({
      source: 'photo',
      store: 'Lidl',
      description: null,
      date: '2026-11-29',
      payer: 'A',
      totalCents: 847,
      items: [
        {
          name: 'Mleko',
          quantityText: '2 x 1,19',
          priceCents: 238,
          discountCents: 0,
          owner: 'S',
        },
        { name: 'Šampon', quantityText: null, priceCents: 249, discountCents: 0, owner: 'B' },
        { name: 'Jajca', quantityText: null, priceCents: 360, discountCents: 50, owner: 'S' },
      ],
      photoKey: uploads[0],
      ocrProvider: 'gemini:test',
    })
    expect(receipts[0]?.owedCents).toBe(249 + 299)
    expect(await screen.findByText('Lidl')).toBeTruthy()
  })

  it('shows by how much the items differ, and lets me save anyway with their sum', async () => {
    const { calls } = await review({
      draft: { ...FAKE_DRAFT, totalCents: 900, warnings: ['sum_mismatch'] },
    })
    expect(screen.getByText(/manj kot na računu/).textContent).toMatch(/0,53.*9,00/)
    fireEvent.click(button('Vseeno shrani'))
    await waitFor(() => expect(saved(calls)?.totalCents).toBe(847))
  })

  it('can fix, add and delete items until the sum matches', async () => {
    const { calls } = await review({
      draft: { ...FAKE_DRAFT, totalCents: 700, warnings: ['sum_mismatch'] },
    })
    expect(screen.getByText(/več kot na računu/)).toBeTruthy()
    await editItem('Uredi artikel Mleko', { name: 'Mleko 3,5%', price: '2,40' })
    await editItem('Dodaj artikel', { name: 'Vrečka', price: '1' })
    fireEvent.click(button('Uredi artikel Šampon'))
    fireEvent.click(await screen.findByRole('button', { name: 'Izbriši artikel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())

    expect(screen.getByText(/Vsota se ujema/)).toBeTruthy()
    fireEvent.click(button('Shrani račun'))
    await waitFor(() => expect(saved(calls)).toBeTruthy())
    expect(saved(calls)!.items.map((i) => [i.name, i.priceCents])).toEqual([
      ['Mleko 3,5%', 240],
      ['Jajca', 360],
      ['Vrečka', 100],
    ])
  })

  it('does not accept an item without a name or price', async () => {
    await review()
    fireEvent.click(button('Dodaj artikel'))
    const dialog = await screen.findByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dodaj' }))
    expect(within(dialog).getByText('Vpiši ime artikla.')).toBeTruthy()
    expect(within(dialog).getByText(/Vpiši ceno/)).toBeTruthy()
    expect(screen.getAllByTestId('review-item')).toHaveLength(3)
  })

  it('keeps a discount negative when its amount is corrected', async () => {
    const { calls } = await review({
      draft: {
        ...FAKE_DRAFT,
        totalCents: 200,
        items: [
          { name: 'Kupon', quantityText: null, priceCents: -100, discountCents: 0 },
          { name: 'Mleko', quantityText: null, priceCents: 350, discountCents: 0 },
        ],
      },
    })
    await editItem('Uredi artikel Kupon', { price: '1,50' })
    fireEvent.click(button('Shrani račun'))
    await waitFor(() => expect(saved(calls)?.items[0]?.priceCents).toBe(-150))
  })

  it('blocks saving while a discount is larger than its item', async () => {
    const { calls } = await review({
      draft: {
        ...FAKE_DRAFT,
        totalCents: 747,
        skippedDiscounts: [{ name: 'Popust', cents: 300, item: 1 }],
        warnings: ['discount_exceeds_item', 'sum_mismatch'],
      },
    })
    expect(screen.getByText(/ni upoštevan/)).toBeTruthy()
    fireEvent.click(button('Vseeno shrani'))
    expect(screen.getByRole('alert').textContent).toContain('večji od artikla »Šampon«')
    expect(saved(calls)).toBeUndefined()

    await editItem('Uredi artikel Šampon', { price: '1,50' })
    expect(screen.queryByText(/ni upoštevan/)).toBeNull()
    fireEvent.click(button('Vseeno shrani'))
    await waitFor(() => expect(saved(calls)).toBeTruthy())
  })

  it('blocks a person whose items would add up to less than 0', async () => {
    const { calls } = await review({
      draft: {
        ...FAKE_DRAFT,
        items: [
          { name: 'Kupon', quantityText: null, priceCents: -100, discountCents: 0 },
          { name: 'Mleko', quantityText: null, priceCents: 947, discountCents: 0 },
        ],
      },
    })
    fireEvent.click(button('Kupon: Bor'))
    fireEvent.click(button('Shrani račun'))
    expect(screen.getByRole('alert').textContent).toContain('večji od artiklov (Bor)')
    expect(saved(calls)).toBeUndefined()
  })

  it('asks for what could not be read', async () => {
    const { calls } = await review({
      draft: { ...FAKE_DRAFT, store: null, date: null, totalCents: null },
    })
    expect(screen.getByText(/Skupnega zneska na računu ni bilo mogoče prebrati/)).toBeTruthy()
    fireEvent.click(button('Shrani račun'))
    expect(screen.getByText('Vpiši trgovino.')).toBeTruthy()
    expect(screen.getByText('Izberi datum.')).toBeTruthy()
    expect(saved(calls)).toBeUndefined()
  })

  it('keeps everything when saving fails', async () => {
    const view = await review({
      handler: ({ path, method }) => {
        if (path === '/api/receipts' && method === 'POST') throw new TypeError('offline')
        return undefined
      },
    })
    fireEvent.click(button('Šampon: Bor'))
    fireEvent.click(button('Shrani račun'))
    expect((await screen.findByRole('alert')).textContent).toContain('Račun ni shranjen')
    expect(path(view)).toBe('/receipts/new/review')
    expect(pressed('Šampon: Bor')).toBe(true)
  })

  it('asks before an unsaved receipt is thrown away', async () => {
    const view = await review()
    fireEvent.click(button('Nazaj'))
    let dialog = await screen.findByRole('dialog', { name: 'Zavržeš račun?' })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Prekliči' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(path(view)).toBe('/receipts/new/review')

    // The swipe back of the phone asks as well.
    await act(async () => void view.router.navigate(-1))
    dialog = await screen.findByRole('dialog', { name: 'Zavržeš račun?' })
    expect(path(view)).toBe('/receipts/new/review')
    fireEvent.click(within(dialog).getByRole('button', { name: 'Da, zavrzi' }))
    await waitFor(() => expect(path(view)).toBe('/'))
    expect(saved(view.calls)).toBeUndefined()
  })

  it('belongs to the finished list it was started from', async () => {
    const list = fakeList({ title: 'Sobotni nakup', status: 'done', finishedAt: '2026-12-01' })
    const { calls } = mockApi({ lists: [list] })
    const { router } = renderApp(`/lists/${list.id}`)
    fireEvent.click(await screen.findByRole('button', { name: 'Dodaj račun' }))
    await screen.findByRole('dialog', { name: 'Dodaj račun' })
    pick('library-input')
    expect((await screen.findByTestId('for-list')).textContent).toContain('Sobotni nakup')
    expect(router.state.location.search).toBe(`?list=${list.id}`)
    fireEvent.click(button('Shrani račun'))
    await waitFor(() => expect(saved(calls)?.listId).toBe(list.id))
  })
})

describe('editing a receipt read from a photo', () => {
  const receipt = {
    ...fakeReceipt(
      {
        source: 'photo',
        store: 'Lidl',
        date: '2026-11-29',
        payer: 'B',
        totalCents: 600,
        items: [
          { name: 'Mleko', priceCents: 200, owner: 'S' },
          { name: 'Sir', priceCents: 400, owner: 'A' },
        ],
      },
      'A',
    ),
    id: 'edit-me',
  }
  const items = [
    { name: 'Mleko', priceCents: 200, owner: 'S' as const },
    { name: 'Sir', priceCents: 400, owner: 'A' as const },
  ].map((item, position) => ({
    ...item,
    id: `i-${position}`,
    position,
    quantityText: null,
    discountCents: 0,
  }))

  it('opens the same screen with the saved owners and saves the changes', async () => {
    const { calls } = mockApi({
      receipts: [receipt],
      handler: ({ path, method }) =>
        path === '/api/receipts/edit-me' && method === 'GET'
          ? {
              status: 200,
              body: {
                receipt: { ...receipt, items, archived: false, listTitle: null, photoKey: null },
              },
            }
          : undefined,
    })
    const { router } = renderApp('/receipts/edit-me')
    fireEvent.click(await screen.findByRole('button', { name: 'Uredi' }))
    await screen.findByRole('heading', { name: 'Uredi račun' })
    expect(pressed(`Mleko: skupno`)).toBe(true)
    expect(pressed(`Sir: ${TEST_USER.name}`)).toBe(true)
    // What the paper said is no longer known.
    expect(screen.queryByText(/Vsota se ujema|na računu/)).toBeNull()

    fireEvent.click(button(`Sir: ${TEST_PARTNER.name}`))
    fireEvent.click(button('Shrani spremembe'))
    await waitFor(() => expect(router.state.location.pathname).toBe('/receipts/edit-me'))
    const body = calls.find((c) => c.method === 'PATCH')!.body as CreateReceiptInput
    expect(body).toMatchObject({ source: 'photo', payer: 'B', totalCents: 600 })
    expect(body.items.map((i) => i.owner)).toEqual(['S', 'B'])
    expect(body).not.toHaveProperty('photoKey')
  })
})
