import { createContext, use, useEffect, useRef } from 'react'
import type { UserId } from '../../shared/users'
import type { LiveStatus } from './connection'

/** What a screen hears: a list changed on the other phone, or it should reload everything. */
export type LiveEvent = { type: 'changed'; listId: string } | { type: 'resync' }

export type LiveContextValue = {
  status: LiveStatus
  /** Who is on which list right now (list id → user ids). */
  presence: Record<string, UserId[]>
  subscribe: (listener: (event: LiveEvent) => void) => () => void
}

export const NO_PRESENCE: Record<string, UserId[]> = {}

export const LiveContext = createContext<LiveContextValue>({
  status: 'off',
  presence: NO_PRESENCE,
  subscribe: () => () => {},
})

export function useLive() {
  return use(LiveContext)
}

/** Calls `handler` for every live event while the screen is shown. */
export function useLiveEvents(handler: (event: LiveEvent) => void) {
  const { subscribe } = useLive()
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => subscribe((event) => latest.current(event)), [subscribe])
}
