import { useImperativeHandle, useRef, type Ref } from 'react'
import type { PhotoSource } from './context'

export type PhotoPickerHandle = { open: (source: PhotoSource) => void }

/**
 * The hidden file inputs behind "Fotografiraj račun" (opens the camera at once) and
 * "Priloži fotografijo" (the photo library or Files).
 */
export function PhotoPicker({
  ref,
  onPick,
}: {
  ref: Ref<PhotoPickerHandle>
  onPick: (file: File, source: PhotoSource) => void
}) {
  const camera = useRef<HTMLInputElement>(null)
  const library = useRef<HTMLInputElement>(null)
  useImperativeHandle(ref, () => ({
    open: (source) => (source === 'camera' ? camera : library).current?.click(),
  }))
  return (['camera', 'library'] as const).map((source) => (
    <input
      key={source}
      ref={source === 'camera' ? camera : library}
      type="file"
      accept="image/*"
      capture={source === 'camera' ? 'environment' : undefined}
      tabIndex={-1}
      aria-hidden="true"
      data-testid={`${source}-input`}
      className="hidden"
      onChange={(event) => {
        const file = event.target.files?.[0]
        // Cleared, so picking the same file again still counts as a change.
        event.target.value = ''
        if (file) onPick(file, source)
      }}
    />
  ))
}
