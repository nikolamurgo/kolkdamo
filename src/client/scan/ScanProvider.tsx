import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import type { ReadReceiptResult } from '../../shared/schemas'
import { api, ApiError } from '../lib/api'
import { compressPhoto, PhotoError, uploadPhoto } from '../lib/photo'
import { ScanContext, type PhotoSource, type Scan, type ScanProblem } from './context'

/**
 * Carries a receipt photo from the "+" sheet through Branje računa to Pregled računa:
 * compress → upload → read. Nothing is saved until the person confirms the review.
 */
export function ScanProvider({ children }: { children: ReactNode }) {
  const [scan, setScan] = useState<Scan | null>(null)
  // What an attempt still has: its photo may be compressed and uploaded already.
  const current = useRef<{
    file: Blob
    source: PhotoSource
    url: string | null
    photoKey: string | null
  } | null>(null)
  // Answers of an attempt that was replaced or cancelled are ignored.
  const attempt = useRef(0)

  const run = useCallback(async () => {
    const photo = current.current
    if (!photo) return
    const mine = ++attempt.current
    const isCurrent = () => attempt.current === mine
    try {
      if (!photo.photoKey) {
        setScan({ ...photo, state: 'uploading' })
        const compressed = await compressPhoto(photo.file)
        if (!isCurrent()) return
        photo.url ??= URL.createObjectURL(compressed)
        setScan({ ...photo, state: 'uploading' })
        const photoKey = await uploadPhoto(compressed)
        if (!isCurrent()) return
        photo.photoKey = photoKey
      }
      const { photoKey } = photo
      setScan({ ...photo, state: 'reading' })
      const { draft, provider } = await api<ReadReceiptResult>('/ocr', {
        method: 'POST',
        body: { photoKey },
      })
      if (!isCurrent()) return
      setScan(
        draft.items.length > 0
          ? { ...photo, photoKey, state: 'ready', draft, provider }
          : { ...photo, state: 'failed', problem: 'unreadable' },
      )
    } catch (error) {
      if (!isCurrent()) return
      // The server no longer has this upload, so a new attempt uploads it again.
      if (error instanceof ApiError && error.code === 'not_found') photo.photoKey = null
      setScan({ ...photo, state: 'failed', problem: problemOf(error) })
    }
  }, [])

  const clear = useCallback(() => {
    attempt.current++
    if (current.current?.url) URL.revokeObjectURL(current.current.url)
    current.current = null
    setScan(null)
  }, [])

  const start = useCallback(
    (file: Blob, source: PhotoSource) => {
      clear()
      current.current = { file, source, url: null, photoKey: null }
      void run()
    },
    [clear, run],
  )

  const value = useMemo(
    () => ({ scan, start, retry: () => void run(), clear }),
    [scan, start, run, clear],
  )
  return <ScanContext value={value}>{children}</ScanContext>
}

function problemOf(error: unknown): ScanProblem {
  if (error instanceof PhotoError) return error.problem
  const code = error instanceof ApiError ? error.code : 'internal'
  if (code === 'network') return 'network'
  return code === 'ocr_unreadable' ? 'unreadable' : 'unavailable'
}
