import { useCallback, useEffect, useState } from 'react'
import { api, ApiError } from './api'

type State<T> = { data: T | undefined; error: ApiError | undefined }

/**
 * Loads `path` from the API, and again whenever the app comes back to the
 * foreground (so the other person's changes show up). Keeps the last data on
 * errors, so a failed refresh doesn't blank the screen. A null path loads nothing.
 */
export function useApiData<T>(path: string | null) {
  const [state, setState] = useState<State<T>>({ data: undefined, error: undefined })
  const [version, setVersion] = useState(0)
  const reload = useCallback(() => setVersion((v) => v + 1), [])

  useEffect(() => {
    if (path === null) return
    let active = true
    api<T>(path).then(
      (data) => {
        if (active) setState({ data, error: undefined })
      },
      (error: unknown) => {
        if (!active) return
        const apiError = error instanceof ApiError ? error : new ApiError('internal', 0)
        setState((previous) => ({ data: previous.data, error: apiError }))
      },
    )
    return () => {
      active = false
    }
  }, [path, version])

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') reload()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [reload])

  return {
    ...state,
    loading: path !== null && state.data === undefined && state.error === undefined,
    reload,
  }
}
