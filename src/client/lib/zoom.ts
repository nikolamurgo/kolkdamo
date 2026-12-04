/** Zoom and pan of the full-screen photo. */

const MAX_SCALE = 4

export type View = { scale: number; x: number; y: number }
export const FIT: View = { scale: 1, x: 0, y: 0 }

type Size = { width: number; height: number }

/**
 * Keeps the zoom between fitting the screen and 4×, and a zoomed photo from being dragged
 * past its own edges. `photo` is its size on screen before zooming.
 */
export function clampView(view: View, frame?: { screen: Size; photo: Size }): View {
  const scale = Math.min(MAX_SCALE, Math.max(1, view.scale))
  if (!frame || scale === 1) return { scale, x: 0, y: 0 }
  const maxX = Math.max(0, (scale * frame.photo.width - frame.screen.width) / 2)
  const maxY = Math.max(0, (scale * frame.photo.height - frame.screen.height) / 2)
  return {
    scale,
    x: Math.min(maxX, Math.max(-maxX, view.x)),
    y: Math.min(maxY, Math.max(-maxY, view.y)),
  }
}
