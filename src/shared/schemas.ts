import { z } from 'zod'
import { isIsoDate, MIN_DATE, todayIso } from './dates'
import { MAX_AMOUNT_CENTS, OWNERS, type BalanceDirection } from './money'
import { USER_IDS, type Gender, type UserId } from './users'

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(1).max(200),
})
export type LoginInput = z.infer<typeof loginSchema>

/** One of the two people, as the other one sees them. */
export type Person = {
  id: UserId
  name: string
  gender: Gender | null
  /** The name in the dative case, for "Dolguješ …". */
  nameDative: string | null
}

/** The signed-in user as the client sees it. */
export type AuthUser = Person & { email: string; locale: 'sl' | 'en' }

/** Returned by login and /auth/me. */
export type SessionInfo = { user: AuthUser; partner: Person | null }

// ---------------------------------------------------------------- receipts

/** A calendar date from 2000-01-01 up to today (in Ljubljana); never in the future. */
export const pastDateSchema = z
  .string()
  .refine(isIsoDate, 'Not a date')
  .refine((date) => date >= MIN_DATE && date <= todayIso(), 'Date out of range')

const cents = z.number().int().min(0).max(MAX_AMOUNT_CENTS)

export const receiptItemSchema = z.object({
  name: z.string().trim().min(1).max(120),
  quantityText: z
    .string()
    .trim()
    .max(60)
    .nullish()
    .transform((v) => v || null),
  /** After discounts. Negative only for a discount with no item before it. */
  priceCents: z.number().int().min(-MAX_AMOUNT_CENTS).max(MAX_AMOUNT_CENTS),
  discountCents: cents.default(0),
  owner: z.enum(OWNERS),
})

export const createReceiptSchema = z.object({
  /** Photo receipts arrive with OCR (Session 14). */
  source: z.literal('manual'),
  store: z.string().trim().min(1).max(60),
  description: z
    .string()
    .trim()
    .max(200)
    .nullish()
    .transform((v) => v || null),
  date: pastDateSchema,
  payer: z.enum(USER_IDS),
  totalCents: cents,
  items: z.array(receiptItemSchema).min(1).max(200),
})
export type CreateReceiptInput = z.input<typeof createReceiptSchema>

export const receiptStatusSchema = z.enum(['open', 'settled'])
export type ReceiptStatus = z.infer<typeof receiptStatusSchema>

/** A receipt card: everything except the items. */
export type ReceiptSummary = {
  id: string
  source: 'photo' | 'manual'
  store: string
  description: string | null
  date: string
  payer: UserId
  totalCents: number
  aCents: number
  bCents: number
  sCents: number
  owedCents: number
  status: ReceiptStatus
  settledAt: string | null
  createdBy: UserId
  createdAt: string
}

export type BalanceInfo = {
  amountCents: number
  direction: BalanceDirection
  openCount: number
  /** Totals of the open receipts each person paid at the till. */
  paidByMeCents: number
  paidByOtherCents: number
}

/** Error codes the API returns in `{error: {code, message}}`; the client localises them. */
export type ApiErrorCode =
  | 'invalid_input'
  | 'invalid_receipt'
  | 'invalid_credentials'
  | 'too_many_attempts'
  | 'unauthorized'
  | 'forbidden_origin'
  | 'not_found'
  | 'internal'
