import { z } from 'zod'
import type { UserId } from './users'

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(200),
})
export type LoginInput = z.infer<typeof loginSchema>

/** The signed-in user as the client sees it. */
export type AuthUser = { id: UserId; name: string; email: string; locale: 'sl' | 'en' }

/** Error codes the API returns in `{error: {code, message}}`; the client localises them. */
export type ApiErrorCode =
  | 'invalid_input'
  | 'invalid_credentials'
  | 'too_many_attempts'
  | 'unauthorized'
  | 'forbidden_origin'
  | 'not_found'
  | 'internal'
