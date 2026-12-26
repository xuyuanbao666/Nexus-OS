import type { AppId } from './registry'
export interface Rect {
  x: number
  y: number
  w: number
  h: number
}
export type Mode = 'normal' | 'max' | 'left' | 'right'
export interface Frame extends Rect {
  id: AppId
  mode: Mode
  minimized: boolean
  automatic?: boolean
}
export type Screen = { w: number; h: number }
export const screenSize = () => ({ w: window.innerWidth, h: window.innerHeight })
export const compact = ({ w }: Screen) => w < 960
export function limits(s: Screen) {
  return { x: 8, y: 43, w: s.w - 16, h: Math.max(150, s.h - 137) }
}
export function initialFrame(id: AppId, s: Screen): Frame {
  if (compact(s)) return initialFrame(id, { w: 1280, h: 720 })
  const gap = Math.max(20, Math.round(s.w * 0.019)),
    total = Math.min(1550, Math.round(s.w * (s.w < 1200 ? 0.94 : 0.89)))
  const margin = Math.round((s.w - total) / 2),
    aw = Math.max(360, Math.round(total * 0.34))
  const section = limits(s),
    h = Math.min(790, Math.round(Math.min(section.h, Math.max(514, s.h * 0.696))))
  const w =
    id === 'assistant'
      ? aw
      : id === 'files' || id === 'notes'
        ? total - gap - aw
        : Math.min(s.w - 60, id === 'tasks' ? 620 : 810)
  const x =
    id === 'assistant' ? margin + total - aw : id === 'files' || id === 'notes' ? margin : (s.w - w) / 2
  return {
    id,
    mode: 'normal',
    minimized: false,
    automatic: true,
    x,
    y: Math.round(section.y + (section.h - h) / 2),
    h,
    w,
  }
}
export function clamp(r: Rect, s: Screen, id: AppId) {
  const m = limits(s)
  const w = Math.min(m.w, Math.max(id === 'assistant' ? 344 : 440, r.w)),
    h = Math.min(m.h, Math.max(360, r.h))
  return {
    x: Math.min(Math.max(m.x, r.x), m.x + m.w - w),
    y: Math.min(Math.max(m.y, r.y), m.y + m.h - h),
    w,
    h,
  }
}
export function resolve(f: Frame, s: Screen): Rect {
  if (compact(s)) {
    const w = f.id === 'assistant' ? Math.min(460, s.w - 12) : s.w - 12
    return { x: s.w - 6 - w, y: 40, w, h: Math.max(130, s.h - 118) }
  }
  if (f.mode === 'normal') return clamp(f.automatic ? initialFrame(f.id, s) : f, s, f.id)
  const m = limits(s)
  if (f.mode === 'max') return m
  const w = Math.floor((m.w - 8) / 2)
  return { ...m, x: f.mode === 'left' ? m.x : s.w - w - 8, w }
}
export function resize(f: Frame, edge: string, dx: number, dy: number, s: Screen): Rect {
  const a = resolve(f, s),
    r = { ...a }
  if (!edge) {
    r.x += dx
    r.y += dy
  }
  if (edge.includes('e')) r.w += dx
  if (edge.includes('s')) r.h += dy
  if (edge.includes('w')) r.w -= Math.max(-r.x + 8, dx)
  if (edge.includes('n')) r.h -= Math.max(-r.y + 43, dy)
  const b = clamp(r, s, f.id)
  if (edge.includes('w')) b.x = a.x + a.w - b.w
  if (edge.includes('n')) b.y = a.y + a.h - b.h
  return clamp(b, s, f.id)
}
