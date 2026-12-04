import { DurableObject } from 'cloudflare:workers'
import {
  CLIENT_ID_PATTERN,
  LIST_ID_PATTERN,
  LIVE_PING,
  LIVE_PONG,
  type LiveServerMessage,
} from '../../shared/live'
import { isUserId, type UserId } from '../../shared/users'

/** The one room both phones share. */
export const ROOM_NAME = 'household'

/** Headers the app Worker sets when it hands over a connection (never from the phone). */
export const ROOM_USER_HEADER = 'X-Kd-User'
export const ROOM_CLIENT_HEADER = 'X-Kd-Client'

/** Far more than two phones need; stops a runaway loop from piling up sockets. */
export const MAX_SOCKETS = 20

/** The longest message the room reads; a view message is well under this. */
const MAX_MESSAGE_LENGTH = 200

type Attachment = { user: UserId; client: string; listId: string | null }

/**
 * Live sync for the shopping lists. Uses the WebSocket Hibernation API: the room
 * sleeps while nothing happens, and pings are answered without waking it.
 * It is reachable only through the app Worker, which signs the user in first.
 */
export class ListsRoom extends DurableObject {
  constructor(ctx: DurableObjectState, env: Cloudflare.Env) {
    super(ctx, env)
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(LIVE_PING, LIVE_PONG))
  }

  override async fetch(request: Request): Promise<Response> {
    const user = request.headers.get(ROOM_USER_HEADER)
    const client = request.headers.get(ROOM_CLIENT_HEADER) ?? ''
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 })
    }
    if (!isUserId(user) || !CLIENT_ID_PATTERN.test(client)) {
      return new Response(null, { status: 400 })
    }
    if (this.ctx.getWebSockets().length >= MAX_SOCKETS) {
      return new Response(null, { status: 429 })
    }

    const pair = new WebSocketPair()
    const [phone, room] = [pair[0], pair[1]]
    this.ctx.acceptWebSocket(room)
    room.serializeAttachment({ user, client, listId: null } satisfies Attachment)
    this.sendPresence()
    return new Response(null, { status: 101, webSocket: phone })
  }

  override webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    if (typeof message !== 'string' || message.length > MAX_MESSAGE_LENGTH) return
    let parsed: unknown
    try {
      parsed = JSON.parse(message)
    } catch {
      return
    }
    if (typeof parsed !== 'object' || parsed === null) return
    const { type, listId } = parsed as { type?: unknown; listId?: unknown }
    if (type !== 'view') return
    if (listId !== null && (typeof listId !== 'string' || !LIST_ID_PATTERN.test(listId))) return

    const attachment = ws.deserializeAttachment() as Attachment
    if (attachment.listId === listId) return
    ws.serializeAttachment({ ...attachment, listId } satisfies Attachment)
    this.sendPresence()
  }

  override webSocketClose(ws: WebSocket, code: number, reason: string) {
    this.sendPresence(ws)
    try {
      ws.close(code, reason)
    } catch {
      // Already closed, or a code that can't be sent back (1005/1006).
    }
  }

  override webSocketError(ws: WebSocket) {
    this.sendPresence(ws)
  }

  /** Called by the app Worker after a change to a list is saved. */
  changed(listId: string, by: string | null) {
    this.broadcast({ type: 'changed', listId, by })
  }

  /** How many phones are connected (for tests and checks). */
  connectionCount() {
    return this.ctx.getWebSockets().length
  }

  /** Who is on which list; `leaving` is a socket that is closing and no longer counts. */
  private sendPresence(leaving?: WebSocket) {
    const lists: Record<string, UserId[]> = {}
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === leaving) continue
      const { user, listId } = ws.deserializeAttachment() as Attachment
      if (listId === null) continue
      const users = (lists[listId] ??= [])
      if (!users.includes(user)) users.push(user)
    }
    for (const users of Object.values(lists)) users.sort()
    this.broadcast({ type: 'presence', lists }, leaving)
  }

  private broadcast(message: LiveServerMessage, except?: WebSocket) {
    const text = JSON.stringify(message)
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue
      try {
        ws.send(text)
      } catch {
        // The socket is closing; its close handler updates the others.
      }
    }
  }
}
