import { z } from 'zod'
import { isIsoDate, MIN_DATE, todayIso } from './dates'
import {
  addDays,
  LIST_UNITS,
  MAX_DUE_DAYS_AHEAD,
  MAX_LIST_QUANTITY,
  roundQuantity,
  type ListUnit,
} from './lists'
import { photoKeySchema } from './photos'
import { MAX_AMOUNT_CENTS, OWNERS, type BalanceDirection, type Owner } from './money'
import type { ReceiptDraft } from './receipt-draft'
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

/** The most items one receipt can have. */
export const MAX_ITEMS = 200

export const createReceiptSchema = z.object({
  /** `photo`: read from its photo and reviewed. `manual`: one amount typed in. */
  source: z.enum(['photo', 'manual']),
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
  items: z.array(receiptItemSchema).min(1).max(MAX_ITEMS),
  /** The finished shopping list this receipt is for ("Zaključi in dodaj račun"). */
  listId: z
    .string()
    .min(1)
    .max(64)
    .nullish()
    .transform((v) => v ?? null),
  /**
   * A photo uploaded with POST /uploads. When editing: left out keeps the current photo,
   * null removes it and a new key replaces it.
   */
  photoKey: photoKeySchema.nullable().optional(),
  /** Which reader read the photo, as POST /ocr returned it. Kept only for photo receipts. */
  ocrProvider: z
    .string()
    .regex(/^[\w.:/-]{1,80}$/)
    .optional(),
})
export type CreateReceiptInput = z.input<typeof createReceiptSchema>

/**
 * Editing replaces the whole receipt, so it takes the same body as creating one. The link to
 * a shopping list is set when the receipt is made and never changes, so `listId` is ignored.
 */
export const updateReceiptSchema = createReceiptSchema
export type UpdateReceiptInput = CreateReceiptInput

/** POST /ocr: the uploaded photo to read. */
export const readReceiptSchema = z.object({ photoKey: photoKeySchema })
export type ReadReceiptResult = { draft: ReceiptDraft; provider: string }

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
  /** The shopping list it was added for, if any. */
  listId: string | null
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
export type ReceiptDetail = ReceiptSummary & {
  items: ReceiptItem[]
  archived: boolean
  /** The title of the list in `listId`. */
  listTitle: string | null
  /** Set when it has a photo, served by GET /receipts/:id/photo. */
  photoKey: string | null
}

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

// ---------------------------------------------------------------- shopping lists

/** A due date: today (in Ljubljana) or later, up to two years ahead. */
export const dueDateSchema = z
  .string()
  .refine(isIsoDate, 'Not a date')
  .refine((date) => {
    const today = todayIso()
    return date >= today && date <= addDays(today, MAX_DUE_DAYS_AHEAD)
  }, 'Date out of range')

const listTitle = z.string().trim().min(1).max(60)

export const createListSchema = z.object({
  title: listTitle,
  dueDate: dueDateSchema.nullish().transform((v) => v ?? null),
})
export type CreateListInput = z.input<typeof createListSchema>

/**
 * Title and/or due date. The date is checked by the route: a date that has passed may stay
 * as it is, but a new one must be today or later.
 */
export const updateListSchema = z
  .object({
    title: listTitle.optional(),
    dueDate: z.string().nullable().optional(),
  })
  .refine((v) => v.title !== undefined || v.dueDate !== undefined, 'Nothing to change')
export type UpdateListInput = z.input<typeof updateListSchema>

/** Up to 9999, kept to three decimals (0,5 kg; 0,25 l). */
export const listQuantitySchema = z
  .number()
  .positive()
  .max(MAX_LIST_QUANTITY)
  .transform(roundQuantity)
  .refine((q) => q > 0, 'Too small')

const itemName = z.string().trim().min(1).max(80)

export const createListItemSchema = z.object({
  name: itemName,
  quantity: listQuantitySchema.default(1),
  unit: z.enum(LIST_UNITS).default('kos'),
})
export type CreateListItemInput = z.input<typeof createListItemSchema>

/** Tick or untick, and/or change what the item is. */
export const updateListItemSchema = z
  .object({
    checked: z.boolean().optional(),
    name: itemName.optional(),
    quantity: listQuantitySchema.optional(),
    unit: z.enum(LIST_UNITS).optional(),
  })
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Nothing to change')
export type UpdateListItemInput = z.input<typeof updateListItemSchema>

export const listStatusSchema = z.enum(['active', 'done'])
export type ListStatus = z.infer<typeof listStatusSchema>

/** A list card: the list and how far the shopping is. */
export type ListSummary = {
  id: string
  title: string
  dueDate: string | null
  status: ListStatus
  createdBy: UserId
  createdAt: string
  finishedAt: string | null
  itemCount: number
  checkedCount: number
  /** The receipt added for this list after it was finished. */
  receiptId: string | null
}

export type ListItem = {
  id: string
  name: string
  quantity: number
  unit: ListUnit
  addedBy: UserId
  checkedBy: UserId | null
  checkedAt: string | null
  position: number
  createdAt: string
}

/**
 * Seznam: the list and its items. Items still to buy come first in the order they were added,
 * then the ones in the basket, the latest ticked first.
 */
export type ListDetail = ListSummary & { items: ListItem[] }

/** Error codes the API returns in `{error: {code, message}}`; the client localises them. */
export type ApiErrorCode =
  | 'invalid_input'
  | 'invalid_receipt'
  | 'receipt_settled'
  | 'receipts_changed'
  | 'list_done'
  | 'list_has_receipt'
  | 'forbidden'
  | 'photo_too_large'
  | 'photo_type'
  | 'ocr_unavailable'
  | 'ocr_unreadable'
  | 'invalid_credentials'
  | 'too_many_attempts'
  | 'unauthorized'
  | 'forbidden_origin'
  | 'not_found'
  | 'internal'
