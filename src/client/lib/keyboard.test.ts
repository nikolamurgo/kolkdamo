import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { watchKeyboard } from './keyboard'

const root = document.documentElement
let visible: EventTarget & { height: number; offsetTop: number; scale: number }
let stop: () => void

beforeEach(() => {
  visible = Object.assign(new EventTarget(), { height: 844, offsetTop: 0, scale: 1 })
  vi.stubGlobal('visualViewport', visible)
  vi.spyOn(root, 'clientHeight', 'get').mockReturnValue(844)
  stop = watchKeyboard()
})
afterEach(() => {
  stop()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const change = (next: Partial<typeof visible>, event = 'resize') => {
  Object.assign(visible, next)
  visible.dispatchEvent(new Event(event))
  return [root.hasAttribute('data-keyboard'), root.style.getPropertyValue('--visible-top')]
}

it('marks the page while the keyboard is open', () => {
  expect(change({})).toEqual([false, '0px'])
  expect(change({ height: 450 })).toEqual([true, '0px'])
  expect(change({ offsetTop: 90 }, 'scroll')).toEqual([true, '90px'])
  expect(change({ height: 844, offsetTop: 0 })).toEqual([false, '0px'])
})

it('ignores browser bars and zooming', () => {
  expect(change({ height: 760 })).toEqual([false, '0px'])
  expect(change({ height: 422, offsetTop: 200, scale: 2 })).toEqual([false, '0px'])
})
