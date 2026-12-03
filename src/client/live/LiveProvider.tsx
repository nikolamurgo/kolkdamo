import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router'
import type { LiveServerMessage } from '../../shared/live'
import { useAuth } from '../auth/context'
import { CLIENT_ID } from '../lib/clientId'
import { LiveConnection, type LiveStatus } from './connection'
import { LiveContext, NO_PRESENCE, type LiveContextValue, type LiveEvent } from './context'

function liveUrl() {
  const scheme = window.location.protocol === 'https:' ? 'wss' : 'ws'
  return `${scheme}://${window.location.host}/api/lists/live?client=${CLIENT_ID}`
}

/** `/lists` is Seznami (null); `/lists/:id` is that list; anything else is outside the lists. */
function listsView(pathname: string): { inLists: boolean; listId: string | null } {
  if (pathname === '/lists') return { inLists: true, listId: null }
  const match = /^\/lists\/([^/]+)$/.exec(pathname)
  if (!match) return { inLists: false, listId: null }
  return { inLists: true, listId: decodeURIComponent(match[1]!) }
}

/**
 * Keeps one live connection while you are in Seznami or a list and the app is on
 * screen. In the background or elsewhere in the app it is closed, so the other phone
 * sees at once that you left.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { status: authStatus } = useAuth()
  const { pathname } = useLocation()
  const { inLists, listId } = listsView(pathname)
  const wanted = authStatus === 'signedIn' && inLists

  const [status, setStatus] = useState<LiveStatus>('off')
  const [presence, setPresence] = useState(NO_PRESENCE)
  const [listeners] = useState(() => new Set<(event: LiveEvent) => void>())
  const [subscribe] = useState(() => (listener: (event: LiveEvent) => void) => {
    listeners.add(listener)
    return () => {
      listeners.delete(listener)
    }
  })
  const connection = useRef<LiveConnection | null>(null)

  useEffect(() => {
    if (!wanted) return
    const emit = (event: LiveEvent) => listeners.forEach((listener) => listener(event))
    const live = new LiveConnection(liveUrl(), {
      onStatus: (next) => {
        setStatus(next)
        // Without a connection, who is where is no longer known.
        if (next !== 'live') setPresence(NO_PRESENCE)
      },
      onMessage: (message: LiveServerMessage) => {
        if (message.type === 'presence') setPresence(message.lists)
        // This phone's own changes are already on screen.
        else if (message.type === 'changed' && message.by !== CLIENT_ID) {
          emit({ type: 'changed', listId: message.listId })
        }
      },
      onOpen: () => emit({ type: 'resync' }),
    })
    connection.current = live
    const onVisibility = () => {
      if (document.visibilityState === 'visible') live.start()
      else live.stop()
    }
    onVisibility()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('online', live.retryNow)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('online', live.retryNow)
      live.stop()
      connection.current = null
    }
  }, [wanted, listeners])

  useEffect(() => {
    connection.current?.view(listId)
  }, [listId, wanted])

  const value: LiveContextValue = {
    status: wanted ? status : 'off',
    presence: wanted ? presence : NO_PRESENCE,
    subscribe,
  }
  return <LiveContext value={value}>{children}</LiveContext>
}
