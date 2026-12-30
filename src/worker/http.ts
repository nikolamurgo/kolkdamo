import type { Context } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { ApiErrorCode, AuthUser } from '../shared/schemas'
import type { Db } from './db'

export type AppEnv = {
  Bindings: Env
  Variables: { db: Db; user: AuthUser }
}

const MESSAGES: Record<ApiErrorCode, string> = {
  invalid_input: 'Invalid input',
  invalid_receipt: 'Receipt totals are not valid',
  receipt_settled: 'The receipt is already settled',
  receipts_changed: 'The selected receipts changed; reload and try again',
  list_done: 'The list is already finished',
  list_has_receipt: 'This list already has a receipt',
  forbidden: 'Not allowed',
  photo_too_large: 'The photo is larger than 2 MB',
  photo_type: 'Only JPEG photos are accepted',
  ocr_unavailable: 'Receipts cannot be read right now',
  ocr_unreadable: 'The receipt could not be read',
  invalid_credentials: 'Wrong email or password',
  too_many_attempts: 'Too many attempts, try again in 15 minutes',
  unauthorized: 'Sign in required',
  forbidden_origin: 'Request origin not allowed',
  not_found: 'Not found',
  internal: 'Internal error',
}

export function apiError(c: Context, status: ContentfulStatusCode, code: ApiErrorCode) {
  return c.json({ error: { code, message: MESSAGES[code] } }, status)
}
