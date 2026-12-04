/**
 * A WebSocket the tests drive by hand: `open()`, `receive()`, `drop()`. Every socket the
 * app creates is kept in `sockets`, so a test can talk to the latest one.
 */
export class FakeSocket {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSING = 2
  static readonly CLOSED = 3
  static sockets: FakeSocket[] = []

  readonly CONNECTING = 0
  readonly OPEN = 1
  readonly CLOSING = 2
  readonly CLOSED = 3
  readyState = FakeSocket.CONNECTING
  sent: string[] = []
  closedByApp = false
  onopen: ((event: Event) => void) | null = null
  onmessage: ((event: MessageEvent) => void) | null = null
  onclose: ((event: CloseEvent) => void) | null = null
  onerror: ((event: Event) => void) | null = null

  constructor(readonly url: string) {
    FakeSocket.sockets.push(this)
  }

  static latest(): FakeSocket | undefined {
    return FakeSocket.sockets.at(-1)
  }

  static reset() {
    FakeSocket.sockets = []
  }

  send(data: string) {
    if (this.readyState !== FakeSocket.OPEN) throw new Error('Not open')
    this.sent.push(data)
  }

  close() {
    this.closedByApp = true
    this.readyState = FakeSocket.CLOSED
  }

  /** The views the app told the room about, in order. */
  views(): (string | null)[] {
    return this.sent
      .filter((raw) => raw.startsWith('{'))
      .map((raw) => (JSON.parse(raw) as { listId: string | null }).listId)
  }

  open() {
    this.readyState = FakeSocket.OPEN
    this.onopen?.(new Event('open'))
  }

  receive(message: unknown) {
    const data = typeof message === 'string' ? message : JSON.stringify(message)
    this.onmessage?.(new MessageEvent('message', { data }))
  }

  /** The line goes down (not closed by the app). */
  drop() {
    this.readyState = FakeSocket.CLOSED
    this.onclose?.(new CloseEvent('close', { code: 1006 }))
  }
}
