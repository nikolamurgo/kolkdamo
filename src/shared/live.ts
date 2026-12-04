import type { UserId } from './users'

/**
 * Live sync for the shopping lists (SPEC §6.5). One room for the household: both
 * phones connect while they are in Seznami or in a list. Every change is saved through
 * the normal API first; the room only says that something changed and who is where.
 */

/** Sent by the app every so often; the room answers without waking up. */
export const LIVE_PING = 'ping'
export const LIVE_PONG = 'pong'

/** Identifies one open copy of the app, so it can skip the news about its own changes. */
export const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/

/** List ids are UUIDs; anything else in a message is ignored. */
export const LIST_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

/** The header the app sends its client id in. */
export const CLIENT_ID_HEADER = 'X-Client-Id'

export type LiveClientMessage = {
  /** The list on screen, or null in Seznami. */
  type: 'view'
  listId: string | null
}

export type LiveServerMessage =
  /** Who is looking at which list right now. */
  | { type: 'presence'; lists: Record<string, UserId[]> }
  /** A list or its items changed; `by` is the client that saved it (null if unknown). */
  | { type: 'changed'; listId: string; by: string | null }
