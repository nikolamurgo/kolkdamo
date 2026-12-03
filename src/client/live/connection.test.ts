import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeSocket } from '../test/fakeSocket'
import {
  CONNECT_GRACE_MS,
  LiveConnection,
  PING_EVERY_MS,
  PONG_TIMEOUT_MS,
  RETRY_DELAYS_MS,
  type LiveStatus,
} from './connection'

const URL = 'wss://kolkdamo.test/api/lists/live?client=test-client'

function setup() {
  const statuses: LiveStatus[] = []
  const messages: unknown[] = []
  const onOpen = vi.fn()
  const live = new LiveConnection(URL, {
    onStatus: (status) => statuses.push(status),
    onMessage: (message) => messages.push(message),
    onOpen,
  })
  const socket = () => FakeSocket.latest()!
  return { live, statuses, messages, onOpen, socket, status: () => statuses.at(-1) }
}

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

describe('LiveConnection', () => {
  it('connects, says which list is on screen and reloads once open', () => {
    const { live, socket, status, onOpen } = setup()
    live.view('list-1')
    live.start()
    expect(socket().url).toBe(URL)
    expect(status()).toBe('connecting')

    socket().open()
    expect(status()).toBe('live')
    expect(socket().views()).toEqual(['list-1'])
    expect(onOpen).toHaveBeenCalledTimes(1)

    live.view(null)
    live.view('list-2')
    expect(socket().views()).toEqual(['list-1', null, 'list-2'])
  })

  it('passes on messages and ignores what it cannot read', () => {
    const { live, socket, messages } = setup()
    live.start()
    socket().open()
    socket().receive({ type: 'presence', lists: { x: ['B'] } })
    socket().receive('not json')
    socket().receive('pong')
    expect(messages).toEqual([{ type: 'presence', lists: { x: ['B'] } }])
  })

  it('says it is reconnecting when the first try is slow', () => {
    const { live, socket, status } = setup()
    live.start()
    vi.advanceTimersByTime(CONNECT_GRACE_MS - 1)
    expect(status()).toBe('connecting')
    vi.advanceTimersByTime(1)
    expect(status()).toBe('reconnecting')
    socket().open()
    expect(status()).toBe('live')
  })

  it('reconnects with growing waits, and from the start after a success', () => {
    const { live, socket, status, onOpen } = setup()
    live.view('list-1')
    live.start()
    socket().open()

    let count = FakeSocket.sockets.length
    for (const delay of [...RETRY_DELAYS_MS, RETRY_DELAYS_MS.at(-1)!]) {
      socket().drop()
      expect(status()).toBe('reconnecting')
      vi.advanceTimersByTime(delay - 1)
      expect(FakeSocket.sockets).toHaveLength(count)
      vi.advanceTimersByTime(1)
      expect(FakeSocket.sockets).toHaveLength(++count)
    }

    socket().open()
    expect(status()).toBe('live')
    // The view is sent again, and the screen reloads what it missed.
    expect(socket().views()).toEqual(['list-1'])
    expect(onOpen).toHaveBeenCalledTimes(2)

    socket().drop()
    vi.advanceTimersByTime(RETRY_DELAYS_MS[0]!)
    expect(FakeSocket.sockets).toHaveLength(count + 1)
  })

  it('pings, and treats a missing pong as a lost line', () => {
    const { live, socket, status } = setup()
    live.start()
    const first = socket()
    first.open()

    vi.advanceTimersByTime(PING_EVERY_MS)
    expect(first.sent.at(-1)).toBe('ping')
    first.receive('pong')
    vi.advanceTimersByTime(PONG_TIMEOUT_MS)
    expect(status()).toBe('live')

    vi.advanceTimersByTime(PING_EVERY_MS - PONG_TIMEOUT_MS)
    expect(first.sent.filter((s) => s === 'ping')).toHaveLength(2)
    vi.advanceTimersByTime(PONG_TIMEOUT_MS)
    expect(status()).toBe('reconnecting')
    expect(first.closedByApp).toBe(true)
    vi.advanceTimersByTime(RETRY_DELAYS_MS[0]!)
    expect(socket()).not.toBe(first)
  })

  it('closes when stopped, and does not come back by itself', () => {
    const { live, socket, status } = setup()
    live.start()
    socket().open()
    live.stop()
    expect(socket().closedByApp).toBe(true)
    expect(status()).toBe('off')
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.sockets).toHaveLength(1)

    live.start()
    expect(FakeSocket.sockets).toHaveLength(2)
    expect(status()).toBe('connecting')
  })

  it('stops a pending retry when stopped', () => {
    const { live, socket } = setup()
    live.start()
    socket().open()
    socket().drop()
    live.stop()
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.sockets).toHaveLength(1)
  })

  it('tries again at once when asked (back online), but not while connected', () => {
    const { live, socket } = setup()
    live.start()
    socket().open()
    live.retryNow()
    expect(FakeSocket.sockets).toHaveLength(1)

    socket().drop()
    vi.advanceTimersByTime(100)
    live.retryNow()
    expect(FakeSocket.sockets).toHaveLength(2)
    // The scheduled retry doesn't open a second socket later.
    vi.advanceTimersByTime(60_000)
    expect(FakeSocket.sockets).toHaveLength(2)
  })

  it('ignores a late event from a socket it already left', () => {
    const { live, socket, status, messages } = setup()
    live.start()
    const old = socket()
    old.open()
    live.stop()
    live.start()
    old.receive({ type: 'presence', lists: {} })
    old.drop()
    expect(messages).toEqual([])
    expect(status()).toBe('connecting')
  })
})
