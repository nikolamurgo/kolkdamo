import { useState } from 'react'
import { Navigate, useSearchParams } from 'react-router'
import { useBack } from '../lib/useBack'
import { ReviewForm } from '../receipts/ReviewForm'
import { useScan } from '../scan/context'

/** Pregled računa: what was read from the photo, checked and assigned before it is saved. */
export function ReviewPage() {
  const [params] = useSearchParams()
  const listId = params.get('list') || undefined
  const { scan, clear } = useScan()
  // Kept here, so the screen stays whole while it slides away after saving.
  const [read] = useState(scan)
  const back = useBack(listId ? `/lists/${encodeURIComponent(listId)}` : '/')
  // Opened without a photo that was read, for example after a reload.
  if (read?.state !== 'ready') return <Navigate to="/" replace />
  return (
    <ReviewForm
      initial={read.draft}
      printed={read.draft}
      photo={{ key: read.photoKey, provider: read.provider }}
      photoUrl={read.url}
      listId={listId}
      onBack={back}
      onDone={clear}
    />
  )
}
