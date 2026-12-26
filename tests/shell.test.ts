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

test('T11 在窄屏上首次启动后，放大到桌面仍可并排查看索引与助手', () => {
  const phone = { w: 390, h: 844 }
  const note = initialFrame('notes', phone),
    helper = initialFrame('assistant', phone)
  for (const w of [960, 1024, 1280, 1440]) {
    const screen = { w, h: 720 }
    const a = resolve(note, screen),
      b = resolve(helper, screen)
    expect(a.x + a.w).toBeLessThan(b.x)
    expect(b.x + b.w).toBeLessThanOrEqual(w)
  }
})
