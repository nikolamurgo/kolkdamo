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

export async function api<T>(
  path: string,
  init: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown } = {},
): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method: init.method ?? 'GET',
      credentials: 'same-origin',
      // The client id lets the live connection skip the news about this phone's own changes.
      headers:
        init.body === undefined
          ? { [CLIENT_ID_HEADER]: CLIENT_ID }
          : { [CLIENT_ID_HEADER]: CLIENT_ID, 'Content-Type': 'application/json' },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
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
