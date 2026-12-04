import { CLIENT_ID_HEADER } from '../../shared/live'
import type { ApiErrorCode } from '../../shared/schemas'
import { CLIENT_ID } from './clientId'

/** An API error, or `network` when the request never got an answer. */
export class ApiError extends Error {
  constructor(
    readonly code: ApiErrorCode | 'network',
    readonly status: number,
  ) {
    super(code)
  }
}

type Listener = () => void
const unauthorizedListeners = new Set<Listener>()

/** Called whenever the server says the session is gone (e.g. 30 minutes without use). */
export function onUnauthorized(listener: Listener): () => void {
  unauthorizedListeners.add(listener)
  return () => unauthorizedListeners.delete(listener)
}

/** Sends JSON, or a file (a Blob) as it is, with its own type. */
export async function api<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  const { body } = init
  const file = body instanceof Blob ? body : null
  // The client id lets the live connection skip the news about this phone's own changes.
  const headers: Record<string, string> = { [CLIENT_ID_HEADER]: CLIENT_ID }
  if (body !== undefined) headers['Content-Type'] = file ? file.type : 'application/json'
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      headers,
      body: body === undefined ? undefined : (file ?? JSON.stringify(body)),
    })
  } catch {
    throw new ApiError('network', 0)
  }

  if (res.status === 204) return undefined as T
  const data = (await res.json().catch(() => null)) as
    (T & { error?: { code?: ApiErrorCode } }) | null
  if (!res.ok) {
    if (res.status === 401 && data?.error?.code === 'unauthorized') {
      unauthorizedListeners.forEach((listener) => listener())
    }
    throw new ApiError(data?.error?.code ?? 'internal', res.status)
  }
  return data as T
}
