import type { Context } from 'hono'
import { Hono } from 'hono'
import { CLIENT_ID_HEADER, CLIENT_ID_PATTERN } from '../shared/live'
import { apiError, type AppEnv } from './http'
import { ROOM_CLIENT_HEADER, ROOM_NAME, ROOM_USER_HEADER, type ListsRoom } from './rooms/ListsRoom'

function room(env: Env) {
  return (env.ROOMS as DurableObjectNamespace<ListsRoom>).getByName(ROOM_NAME)
}

/**
 * `GET /api/lists/live?client=…`: the live connection for Seznami and the lists.
 * The session cookie signs the user in (requireAuth runs first); the room learns who it
 * is from the headers set here, never from the phone.
 */
export const liveApi = new Hono<AppEnv>()

liveApi.get('/', async (c) => {
  if (c.req.header('Upgrade')?.toLowerCase() !== 'websocket') {
    return c.text('Expected a WebSocket', 426)
  }
  // Browsers always send Origin on a WebSocket; another site must not open one with our cookie.
  if (c.req.header('Origin') !== new URL(c.req.url).origin) {
    return apiError(c, 403, 'forbidden_origin')
  }
  const client = c.req.query('client') ?? ''
  if (!CLIENT_ID_PATTERN.test(client)) return apiError(c, 400, 'invalid_input')

  const headers = new Headers({
    Upgrade: 'websocket',
    [ROOM_USER_HEADER]: c.var.user.id,
    [ROOM_CLIENT_HEADER]: client,
  })
  return room(c.env).fetch(new Request('https://rooms/connect', { headers }))
})

/**
 * Tells both phones that a list changed. Runs after the response, and a failure only
 * logs: the change is saved either way, and the phones reload when they reconnect.
 */
export function notifyListChanged(c: Context<AppEnv>, listId: string) {
  const header = c.req.header(CLIENT_ID_HEADER)
  const by = header && CLIENT_ID_PATTERN.test(header) ? header : null
  c.executionCtx.waitUntil(
    room(c.env)
      .changed(listId, by)
      .catch((error: unknown) => console.error('Live notify failed', error)),
  )
}
