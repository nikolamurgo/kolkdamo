import { LIVE_PING, LIVE_PONG, type LiveServerMessage } from '../../shared/live'

/**
 * - `off`: not wanted (outside the lists, or the app is in the background).
 * - `connecting`: the first try, for up to `CONNECT_GRACE_MS`.
 * - `live`: connected.
 * - `reconnecting`: the connection dropped or is slow to come; shows "Povezujem …".
 */
export type LiveStatus = 'off' | 'connecting' | 'live' | 'reconnecting'

/** Waits between tries after a drop; the last one repeats. */
export const RETRY_DELAYS_MS = [500, 1000, 2000, 4000, 8000, 10000]
/** How long the first try may take before the app says it is reconnecting. */
export const CONNECT_GRACE_MS = 1500
/** A ping this often keeps the line open and finds a dead one (e.g. after losing signal). */
export const PING_EVERY_MS = 25_000
/** No pong within this time means the connection is gone. */
export const PONG_TIMEOUT_MS = 10_000

type Handlers = {
  onStatus: (status: LiveStatus) => void
  onMessage: (message: LiveServerMessage) => void
  /** Every time the connection opens; the screen then loads its data again. */
  onOpen: () => void
}

/**
 * One WebSocket to the lists room that keeps itself up: it reconnects with growing
 * waits, pings to notice a dead line, and tells the room which list is on screen.
 */
export class LiveConnection {
  private ws: WebSocket | null = null
  private wanted = false
  private failures = 0
  private status: LiveStatus = 'off'
  private listId: string | null = null
  private retryTimer: ReturnType<typeof setTimeout> | undefined
  private graceTimer: ReturnType<typeof setTimeout> | undefined
  private pingTimer: ReturnType<typeof setInterval> | undefined
  private pongTimer: ReturnType<typeof setTimeout> | undefined

  constructor(
    private readonly url: string,
    private readonly handlers: Handlers,
  ) {}

  /** Connects (if not already) and keeps the connection up. */
  start() {
    if (this.wanted) return
    this.wanted = true
    this.failures = 0
    this.connect()
  }

  /** Closes the connection; the room hears at once that this phone left. */
  stop() {
    this.wanted = false
    clearTimeout(this.retryTimer)
    this.drop()
    this.setStatus('off')
  }

  /** The list on screen, or null in Seznami. Sent now, and again after every reconnect. */
  view(listId: string | null) {
    this.listId = listId
    this.sendView()
  }

  /** Tries again right away (e.g. when the phone is back online). */
  retryNow = () => {
    if (!this.wanted || this.ws) return
    clearTimeout(this.retryTimer)
    this.connect()
  }

  private connect() {
    const ws = new WebSocket(this.url)
    this.ws = ws
    if (this.failures === 0 && this.status !== 'reconnecting') {
      this.setStatus('connecting')
      clearTimeout(this.graceTimer)
      this.graceTimer = setTimeout(() => {
        if (this.status === 'connecting') this.setStatus('reconnecting')
      }, CONNECT_GRACE_MS)
    }

    ws.onopen = () => {
      if (ws !== this.ws) return
      this.failures = 0
      clearTimeout(this.graceTimer)
      this.setStatus('live')
      this.sendView()
      this.pingTimer = setInterval(() => this.ping(), PING_EVERY_MS)
      this.handlers.onOpen()
    }
    ws.onmessage = (event: MessageEvent) => {
      if (ws !== this.ws || typeof event.data !== 'string') return
      if (event.data === LIVE_PONG) {
        clearTimeout(this.pongTimer)
        return
      }
      let message: LiveServerMessage
      try {
        message = JSON.parse(event.data) as LiveServerMessage
      } catch {
        return
      }
      this.handlers.onMessage(message)
    }
    ws.onclose = () => {
      if (ws === this.ws) this.lost()
    }
  }

  private ping() {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    this.ws.send(LIVE_PING)
    clearTimeout(this.pongTimer)
    this.pongTimer = setTimeout(() => this.lost(), PONG_TIMEOUT_MS)
  }

  /** The line is gone (closed, or no pong): try again after a wait. */
  private lost() {
    this.drop()
    if (!this.wanted) return
    this.setStatus('reconnecting')
    const delay = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)]
    this.failures++
    this.retryTimer = setTimeout(() => this.connect(), delay)
  }

  /** Forgets the current socket and its timers, closing it if it is still open. */
  private drop() {
    clearTimeout(this.graceTimer)
    clearInterval(this.pingTimer)
    clearTimeout(this.pongTimer)
    const ws = this.ws
    this.ws = null
    if (!ws) return
    ws.onopen = ws.onmessage = ws.onclose = null
    if (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN) {
      ws.close(1000)
    }
  }

  private sendView() {
    if (this.ws?.readyState !== WebSocket.OPEN) return
    this.ws.send(JSON.stringify({ type: 'view', listId: this.listId }))
  }

  private setStatus(status: LiveStatus) {
    if (status === this.status) return
    this.status = status
    this.handlers.onStatus(status)
  }
}
