import { expect, test } from 'vitest'
import { clamp, initialFrame, resolve, limits } from '../src/shell/geometry'
test.each([
  [1440, 900],
  [1280, 720],
  [390, 844],
])('T11 布局 %ix%i', (w, h) => {
  const s = { w, h }
  const a = resolve(initialFrame('files', s), s),
    b = resolve(initialFrame('assistant', s), s)
  if (w >= 960) expect(a.x + a.w).toBeLessThan(b.x)
  else expect(a).toEqual(b)
  expect(a.y).toBeGreaterThanOrEqual(35)
  expect(a.y + a.h).toBeLessThanOrEqual(h - 75)
  const r = clamp({ x: 2000, y: -100, w: 2048, h: 1440 }, s, 'files')
  expect(r).toEqual(limits(s))
})
