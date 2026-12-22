/** The frame around the tab: how it is taken hold of, sized and shown. Pure; places are fractions of the picture. */
import type { Region } from './source'

export interface Sides { l: boolean; r: boolean; t: boolean; b: boolean }

const SMALLEST = 0.02
const clamp = (v: number, from: number, to: number) => Math.min(Math.max(v, from), Math.max(from, to))

/** The part of the picture to show for a frame: the frame with a little room, to pull it larger. */
export function around(r: Region): Region {
  const x = Math.max(0, r.x - r.w * 0.08), y = Math.max(0, r.y - r.h * 0.35)
  return { x, y, w: Math.min(1, r.x + r.w * 1.08) - x, h: Math.min(1, r.y + r.h * 1.35) - y }
}

/** Which sides a point takes hold of: those within reach, all of them inside the frame, null outside. */
export function sidesAt(p: { x: number; y: number }, f: { left: number; top: number; right: number; bottom: number }, reach: number): Sides | null {
  if (p.x < f.left - reach || p.x > f.right + reach || p.y < f.top - reach || p.y > f.bottom + reach) return null
  const l = Math.abs(p.x - f.left) <= reach, t = Math.abs(p.y - f.top) <= reach
  const s = { l, r: !l && Math.abs(p.x - f.right) <= reach, t, b: !t && Math.abs(p.y - f.bottom) <= reach }
  return s.l || s.r || s.t || s.b ? s : { l: true, r: true, t: true, b: true }
}

/** The frame after pulling these sides; with all four it moves. */
export function dragged(f: Region, s: Sides, dx: number, dy: number): Region {
  if (s.l && s.r && s.t && s.b) return { ...f, x: clamp(f.x + dx, 0, 1 - f.w), y: clamp(f.y + dy, 0, 1 - f.h) }
  let left = f.x, right = f.x + f.w, top = f.y, bottom = f.y + f.h
  if (s.l) left = clamp(left + dx, 0, right - SMALLEST)
  if (s.r) right = clamp(right + dx, left + SMALLEST, 1)
  if (s.t) top = clamp(top + dy, 0, bottom - SMALLEST)
  if (s.b) bottom = clamp(bottom + dy, top + SMALLEST, 1)
  return { x: left, y: top, w: right - left, h: bottom - top }
}
