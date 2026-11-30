import { describe, expect, it } from 'vitest'
import { directionBetween, tabIndexFor } from './navigation'

describe('tabIndexFor', () => {
  it.each([
    ['/', 0],
    ['/lists', 1],
    ['/lists/abc', 1],
    ['/stats', 2],
    ['/settings', 3],
  ])('maps %s to tab %i', (path, index) => {
    expect(tabIndexFor(path)).toBe(index)
  })

  it('returns -1 for paths outside the tabs', () => {
    expect(tabIndexFor('/nope')).toBe(-1)
    expect(tabIndexFor('/listsx')).toBe(-1)
  })
})

describe('directionBetween', () => {
  it('slides forward to tabs on the right and back to tabs on the left', () => {
    expect(directionBetween(0, 2)).toBe('forward')
    expect(directionBetween(3, 1)).toBe('back')
  })

  it('treats coming from outside the tabs as forward', () => {
    expect(directionBetween(-1, 0)).toBe('forward')
  })
})
