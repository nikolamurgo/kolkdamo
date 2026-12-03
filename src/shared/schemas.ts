import { z } from 'zod'
import { isIsoDate, MIN_DATE, todayIso } from './dates'
import { MAX_AMOUNT_CENTS, OWNERS, type BalanceDirection, type Owner } from './money'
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

/** Editing replaces the whole receipt, so it takes the same body as creating one. */
export const updateReceiptSchema = createReceiptSchema
export type UpdateReceiptInput = CreateReceiptInput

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
  /** The other person (not the creator) edited it last at `editedAt`. */
  editedBy: UserId | null
  editedAt: string | null
}

export type ReceiptItem = {
  id: string
  position: number
  name: string
  quantityText: string | null
  priceCents: number
  discountCents: number
  owner: Owner
}

/** Podrobnosti računa: the card plus its items. */
export type ReceiptDetail = ReceiptSummary & { items: ReceiptItem[]; archived: boolean }

/** A page of the Poravnani tab. */
export type ReceiptPage = { receipts: ReceiptSummary[]; nextCursor: string | null }

/** Poravnaj vse: settle the selected open receipts at once, by their net amount. */
export const settleUpSchema = z.object({
  receiptIds: z
    .array(z.string().min(1).max(64))
    .min(1)
    .max(500)
    .refine((ids) => new Set(ids).size === ids.length, 'Duplicate receipt'),
  /** The net the person saw; refused if the receipts changed since. */
  expectedAmountCents: z.number().int().min(0),
  expectedTo: z.enum(USER_IDS).nullable(),
})
export type SettleUpInput = z.infer<typeof settleUpSchema>

/** A stored settle-up. `from`/`to` are null for a 0 € settlement. */
export type Settlement = {
  id: string
  fromUser: UserId | null
  toUser: UserId | null
  amountCents: number
  confirmedBy: UserId
  createdAt: string
  receiptCount: number
}

export type BalanceInfo = {
  amountCents: number
  direction: BalanceDirection
  openCount: number
  /** Totals of the open receipts each person paid at the till. */
  paidByMeCents: number
  paidByOtherCents: number
  /** For the "Poravnani · n" tab. */
  settledCount: number
}

/** Error codes the API returns in `{error: {code, message}}`; the client localises them. */
export type ApiErrorCode =
  | 'invalid_input'
  | 'invalid_receipt'
  | 'receipt_settled'
  | 'receipts_changed'
  | 'forbidden'
  | 'invalid_credentials'
  | 'too_many_attempts'
  | 'unauthorized'
  | 'forbidden_origin'
  | 'not_found'
  | 'internal'
