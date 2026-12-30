/** Less than this is a browser bar that slides in or out, not a keyboard. */
const MIN_KEYBOARD_HEIGHT = 150

/**
 * iOS lays the on-screen keyboard over the page instead of making the page smaller. This
 * marks <html data-keyboard> while it is open, for the `keyboard:` styles, and keeps
 * --visible-top at how far iOS has moved the visible part of the page down.
 * Returns a function that stops watching.
 */
export function watchKeyboard(): () => void {
  const visible = window.visualViewport
  if (!visible) return () => {}
  const root = document.documentElement
  const update = () => {
    // A zoomed-in page also shows less of itself, without any keyboard.
    const open = visible.scale <= 1 && root.clientHeight - visible.height > MIN_KEYBOARD_HEIGHT
    root.toggleAttribute('data-keyboard', open)
    root.style.setProperty('--visible-top', `${open ? Math.max(0, visible.offsetTop) : 0}px`)
  }
  update()
  visible.addEventListener('resize', update)
  visible.addEventListener('scroll', update)
  return () => {
    visible.removeEventListener('resize', update)
    visible.removeEventListener('scroll', update)
  }
}
