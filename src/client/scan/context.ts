import { createContext, useContext } from 'react'
import type { ReceiptDraft } from '../../shared/receipt-draft'
import type { PhotoProblem } from '../lib/photo'

/** Where the photo came from: "Fotografiraj račun" or "Priloži fotografijo". */
export type PhotoSource = 'camera' | 'library'

export type ScanProblem =
  | PhotoProblem
  /** The reading service is down or its free quota is used up. */
  | 'unavailable'
  /** The photo was read, but there is no usable receipt on it. */
  | 'unreadable'

/** The receipt photo being read. It lives in memory only until the receipt is saved. */
export type Scan = {
  source: PhotoSource
  file: Blob
  /** The compressed photo, for showing it. */
  url: string | null
  /** Set once the photo is uploaded. */
  photoKey: string | null
} & (
  | { state: 'uploading' | 'reading' }
  | { state: 'ready'; photoKey: string; draft: ReceiptDraft; provider: string }
  | { state: 'failed'; problem: ScanProblem }
)

export type ScanContextValue = {
  scan: Scan | null
  /** Uploads and reads a new photo; an earlier one is dropped. */
  start: (file: Blob, source: PhotoSource) => void
  /** Tries the same photo again, without uploading it twice. */
  retry: () => void
  clear: () => void
}

export const ScanContext = createContext<ScanContextValue | null>(null)

export function useScan(): ScanContextValue {
  const value = useContext(ScanContext)
  if (!value) throw new Error('useScan must be used inside ScanProvider')
  return value
}
