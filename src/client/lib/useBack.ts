import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'

/**
 * Goes back one screen, or to `fallback` when this screen was opened directly
 * (a link or a reload), so "Nazaj" never leaves the app.
 */
export function useBack(fallback = '/') {
  const navigate = useNavigate()
  const location = useLocation()
  return useCallback(() => {
    if (location.key === 'default') void navigate(fallback, { replace: true })
    else void navigate(-1)
  }, [fallback, location.key, navigate])
}
