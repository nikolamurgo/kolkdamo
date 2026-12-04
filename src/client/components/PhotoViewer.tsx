import { X } from 'lucide-react'
import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { clampView, FIT, type View } from '../lib/zoom'

const DOUBLE_TAP_SCALE = 2.5
const DOUBLE_TAP_MS = 300

/**
 * The receipt photo on a full, dark screen. Pinch or double-tap to zoom, drag to look
 * around a zoomed photo; the close button or Escape closes it.
 */
export function PhotoViewer({
  src,
  label,
  onClose,
}: {
  src: string
  label: string
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [view, setView] = useState<View>(FIT)
  const [gesture, setGesture] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const photo = useRef<HTMLImageElement>(null)
  const closeButton = useRef<HTMLButtonElement>(null)
  const pointers = useRef(new Map<number, { x: number; y: number }>())
  const start = useRef<{ view: View; distance: number; mid: { x: number; y: number } } | null>(null)
  const lastTap = useRef(0)
  const close = useRef(onClose)
  useEffect(() => {
    close.current = onClose
  }, [onClose])

  // While open: focus on the close button, Escape closes, the page behind doesn't scroll.
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null
    closeButton.current?.focus()
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current()
    }
    document.addEventListener('keydown', onKey)
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = overflow
      previous?.focus()
    }
  }, [])

  const points = () => [...pointers.current.values()]
  const begin = (current: View) => {
    const [a, b] = points()
    if (!a) return (start.current = null)
    const mid = b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : a
    const distance = b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
    start.current = { view: current, distance, mid }
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    event.currentTarget.setPointerCapture?.(event.pointerId)
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    setGesture(true)
    begin(view)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(event.pointerId) || !start.current) return
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const [a, b] = points()
    const from = start.current
    const mid = b ? { x: (a!.x + b.x) / 2, y: (a!.y + b.y) / 2 } : a!
    const scale =
      b && from.distance > 0
        ? from.view.scale * (Math.hypot(a!.x - b.x, a!.y - b.y) / from.distance)
        : from.view.scale
    // One finger only moves a photo that is zoomed in.
    if (!b && from.view.scale === 1) return
    setView(
      clampView(
        { scale, x: from.view.x + mid.x - from.mid.x, y: from.view.y + mid.y - from.mid.y },
        box.current && photo.current
          ? {
              screen: { width: box.current.clientWidth, height: box.current.clientHeight },
              photo: { width: photo.current.offsetWidth, height: photo.current.offsetHeight },
            }
          : undefined,
      ),
    )
  }

  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    const wasTap = pointers.current.size === 1 && start.current?.distance === 0
    const moved =
      start.current &&
      Math.hypot(event.clientX - start.current.mid.x, event.clientY - start.current.mid.y) > 10
    pointers.current.delete(event.pointerId)
    if (pointers.current.size > 0) return begin(view)
    start.current = null
    setGesture(false)
    if (!wasTap || moved) return
    const now = event.timeStamp
    if (now - lastTap.current < DOUBLE_TAP_MS) {
      lastTap.current = 0
      setView((v) => (v.scale > 1 ? FIT : { scale: DOUBLE_TAP_SCALE, x: 0, y: 0 }))
    } else {
      lastTap.current = now
    }
  }

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={label}
      className="appear fixed inset-0 z-50 flex flex-col bg-black"
    >
      <div className="pt-safe px-safe absolute inset-x-0 top-0 z-10 flex justify-end">
        <button
          ref={closeButton}
          type="button"
          aria-label={t('photo.close')}
          onClick={onClose}
          className="press mt-2 flex size-11 items-center justify-center rounded-full bg-black/55 text-white backdrop-blur"
        >
          <X size={22} aria-hidden="true" />
        </button>
      </div>
      <div
        ref={box}
        data-testid="photo-stage"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        className="flex flex-1 touch-none items-center justify-center overflow-hidden select-none"
      >
        <img
          ref={photo}
          src={src}
          alt={label}
          draggable={false}
          style={{
            transform: `translate3d(${view.x}px, ${view.y}px, 0) scale(${view.scale})`,
          }}
          className={[
            'max-h-full max-w-full object-contain will-change-transform',
            gesture ? '' : 'transition-transform duration-300 ease-[var(--ease-ios)]',
          ].join(' ')}
        />
      </div>
    </div>,
    document.body,
  )
}
