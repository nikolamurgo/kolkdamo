import { Image, LoaderCircle, X } from 'lucide-react'
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { PhotoViewer } from '../components/PhotoViewer'
import { compressPhoto, PhotoError, uploadPhoto, type PhotoProblem } from '../lib/photo'

/** The photo of the expense being entered. */
export type PhotoState =
  | { state: 'none' }
  /** The photo the receipt already has, unchanged. */
  | { state: 'saved'; url: string }
  /** Already uploaded by Branje računa, which also owns its preview. */
  | { state: 'scanned'; url: string; key: string }
  | { state: 'uploading'; preview: string | null }
  | { state: 'ready'; preview: string; key: string }
  | { state: 'failed'; preview: string | null; file: Blob; problem: PhotoProblem }

const PROBLEM_TEXT: Record<PhotoProblem, string> = {
  read: 'manual.errors.photoRead',
  too_large: 'manual.errors.photoTooLarge',
  network: 'manual.errors.photoNetwork',
  upload: 'manual.errors.photoUpload',
}

/**
 * "Priloži fotografijo": iOS offers the camera, the photo library or Files. The photo is
 * compressed and uploaded at once, so saving the expense only has to send its key.
 */
export function PhotoField({
  value,
  initialFile,
  onChange,
}: {
  value: PhotoState
  /** Attached at once when the form opens. */
  initialFile?: Blob
  onChange: (next: PhotoState) => void
}) {
  const { t } = useTranslation()
  const input = useRef<HTMLInputElement>(null)
  const attempt = useRef(0)
  const [viewing, setViewing] = useState(false)

  const preview = 'preview' in value ? value.preview : null
  // Each preview is a blob URL of the compressed photo; free it once it is replaced.
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview])
  // A photo picked earlier must not land after a newer one or after "remove".
  useEffect(() => () => void attempt.current++, [])

  const attach = async (file: Blob) => {
    const mine = ++attempt.current
    const current = () => attempt.current === mine
    onChange({ state: 'uploading', preview: null })
    let shown: string | null = null
    try {
      const photo = await compressPhoto(file)
      if (!current()) return
      shown = URL.createObjectURL(photo)
      onChange({ state: 'uploading', preview: shown })
      const key = await uploadPhoto(photo)
      if (current()) onChange({ state: 'ready', preview: shown, key })
    } catch (error) {
      if (!current()) return
      const problem = error instanceof PhotoError ? error.problem : 'upload'
      onChange({ state: 'failed', preview: shown, file, problem })
    }
  }

  const attachInitial = useEffectEvent(() => {
    if (initialFile) void attach(initialFile)
  })
  useEffect(() => attachInitial(), [])

  const pick = () => input.current?.click()
  const remove = () => {
    attempt.current++
    onChange({ state: 'none' })
  }

  const picker = (
    <input
      ref={input}
      type="file"
      accept="image/*"
      tabIndex={-1}
      aria-hidden="true"
      data-testid="photo-input"
      className="hidden"
      onChange={(event) => {
        const file = event.target.files?.[0]
        // Cleared, so picking the same file again still counts as a change.
        event.target.value = ''
        if (file) void attach(file)
      }}
    />
  )

  if (value.state === 'none') {
    return (
      <>
        {picker}
        <button
          type="button"
          onClick={pick}
          className="press flex min-h-16 items-center justify-center gap-2.5 rounded-[20px] border-2 border-dashed border-[#d4d4d8] bg-card px-4 text-[15px] font-bold text-shared"
        >
          <Image size={22} className="shrink-0 text-brand" aria-hidden="true" />
          {t('manual.photo')}{' '}
          <span className="font-semibold text-ink-muted">({t('manual.optional')})</span>
        </button>
      </>
    )
  }

  const src = 'url' in value ? value.url : value.preview
  const uploading = value.state === 'uploading'
  const failed = value.state === 'failed'

  return (
    <section
      aria-label={t('manual.photoTitle')}
      className="appear flex items-center gap-3 rounded-[20px] bg-card p-3"
    >
      {picker}
      <button
        type="button"
        aria-label={t('manual.photoOpen')}
        disabled={!src}
        onClick={() => setViewing(true)}
        className="press relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-[14px] bg-page disabled:cursor-default"
      >
        {src ? (
          <img src={src} alt="" className="size-full object-cover" />
        ) : (
          <Image size={24} className="text-ink-muted" aria-hidden="true" />
        )}
        {uploading && (
          <span className="absolute inset-0 flex items-center justify-center bg-black/35 text-white">
            <LoaderCircle size={22} className="animate-spin" aria-hidden="true" />
          </span>
        )}
      </button>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-[15px] font-bold">{t('manual.photoTitle')}</span>
        <div className="flex flex-wrap items-center gap-x-2" aria-live="polite">
          <span
            role={failed ? 'alert' : undefined}
            className={`text-[13px] ${failed ? 'font-semibold text-due-text' : 'text-ink-muted'}`}
          >
            {failed
              ? t(PROBLEM_TEXT[value.problem])
              : uploading
                ? t('manual.photoUploading')
                : t('manual.photoAttached')}
          </span>
          {!uploading && (
            <button
              type="button"
              onClick={() =>
                failed && value.problem !== 'read' ? void attach(value.file) : pick()
              }
              className="press -my-1 min-h-8 text-[13px] font-bold text-brand"
            >
              {failed && value.problem !== 'read'
                ? t('manual.photoRetry')
                : t('manual.photoReplace')}
            </button>
          )}
        </div>
      </div>
      <button
        type="button"
        aria-label={t('manual.photoRemove')}
        onClick={remove}
        className="press flex size-11 shrink-0 items-center justify-center rounded-full bg-page text-ink"
      >
        <X size={20} aria-hidden="true" />
      </button>
      {viewing && src && (
        <PhotoViewer src={src} label={t('manual.photoTitle')} onClose={() => setViewing(false)} />
      )}
    </section>
  )
}
