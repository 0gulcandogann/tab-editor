/**
 * Finds where on the screen the tab is, from a few full-size pictures of the video: a small tab in a
 * recording of a whole window has to be found before the picture is scaled down, or its strings merge.
 */
import type { Gray } from './detect'

interface Line { y: number; from: number; to: number }
interface Staff { lines: Line[]; from: number; to: number; gap: number }

/** A string differs from what is above and below it by at least this much (0-255). */
const FAINT = 6
/** Share of a line that must be there: numbers and a playhead cover the rest. */
const DENSE = 0.65
/** The two sides of an edge differ by more than this (0-255). */
const EDGE = 30

/** The part of the picture (0-1) with the tab, with room for signs above and below; null when there is none. */
export function locateTab(pictures: Gray[]): { x: number; y: number; w: number; h: number } | null {
  const found = pictures.map(staves)
  // the staff that is there in most of the pictures, and longest
  const alike = (a: Staff, b: Staff) =>
    Math.abs(a.gap - b.gap) <= Math.max(1, a.gap * 0.1) && Math.abs(a.lines[0]!.y - b.lines[0]!.y) <= a.gap * 1.5 && Math.min(a.to, b.to) > Math.max(a.from, b.from)
  let best: Staff[] = [], score = 0
  for (const s of found.flat()) {
    const same = found.flatMap(list => list.filter(o => alike(s, o)).slice(0, 1))
    const n = same.reduce((sum, o) => sum + o.lines.length * (o.to - o.from), 0)
    if (n > score) { score = n; best = same }
  }
  if (!best.length || best.length < Math.min(2, pictures.length)) return null
  // further staves of the same tab, above or below
  const { gap } = best[0]!, left = Math.min(...best.map(s => s.from)), right = Math.max(...best.map(s => s.to))
  const all = [...best, ...found.flat().filter(o => Math.abs(o.gap - gap) <= Math.max(1, gap * 0.1) && Math.min(o.to, right) - Math.max(o.from, left) > (right - left) * 0.5)]
  const { width: W, height: H } = pictures[0]!
  const x0 = Math.max(0, Math.min(...all.map(s => s.from)) - 2 * gap), x1 = Math.min(W, Math.max(...all.map(s => s.to)) + gap)
  const y0 = Math.max(0, Math.min(...all.map(s => s.lines[0]!.y)) - 6 * gap), y1 = Math.min(H, Math.max(...all.map(s => s.lines[s.lines.length - 1]!.y)) + 5 * gap)
  return { x: x0 / W, y: y0 / H, w: (x1 - x0) / W, h: (y1 - y0) / H }
}

function staves(g: Gray): Staff[] {
  const { width: w, height: h, data } = g
  const shortest = Math.max(100, w * 0.1), hole = Math.max(30, w * 0.02)
  const lines: Line[] = []
  for (let y = 3; y < h - 3; y++) for (const sign of [1, -1]) {
    let from = -1, last = -1, n = 0
    const end = () => {
      if (from >= 0 && last - from >= shortest && n > (last - from) * DENSE) {
        // the rows of one thick line become one
        const twin = [...lines].reverse().find(l => y - l.y <= 2 && Math.min(l.to, last) - Math.max(l.from, from) > (last - from) * 0.5)
        if (twin) { twin.from = Math.min(twin.from, from); twin.to = Math.max(twin.to, last) } else lines.push({ y, from, to: last })
      }
      from = -1; n = 0
    }
    for (let x = 0; x < w; x++) {
      const i = y * w + x, v = data[i]!
      const over = (k: number) => sign * (v - data[i - k * w]!) > FAINT && sign * (v - data[i + k * w]!) > FAINT
      if (over(2) || over(3)) { if (from >= 0 && x - last > hole) end(); if (from < 0) from = x; last = x; n++ }
    }
    end()
  }
  lines.sort((a, b) => a.y - b.y)
  const out: Staff[] = [], used = new Set<Line>()
  for (const [i, first] of lines.entries()) {
    if (used.has(first)) continue
    let best: Line[] = []
    for (const second of lines.slice(i + 1)) {
      const gap = second.y - first.y
      if (gap < 5) continue
      if (gap > h / 8) break
      if (!beside(first, second)) continue
      const group = [first, second]
      for (;;) {
        const last = group[group.length - 1]!, want = first.y + ((last.y - first.y) / (group.length - 1)) * group.length
        const next = lines.find(l => Math.abs(l.y - want) <= Math.max(1.5, gap * 0.12) && beside(first, l))
        if (!next || group.length === 8) break
        group.push(next)
      }
      if (group.length > best.length) best = group
    }
    if (best.length < 4) continue
    best.forEach(l => used.add(l))
    best = withoutEdges(best, g, l => l)
    out.push({ lines: best, from: Math.min(...best.map(l => l.from)), to: Math.max(...best.map(l => l.to)), gap: (best[best.length - 1]!.y - best[0]!.y) / (best.length - 1) })
  }
  return out
}

/**
 * Drops outer lines that are really the edge of a box around the tab: the paper is as bright above a
 * string as below it, an edge has two different sides.
 */
export function withoutEdges<T>(lines: T[], g: Gray, at: (line: T) => { y: number; from: number; to: number }): T[] {
  const { width: w, height: h, data } = g
  const edge = (line: T, gap: number) => {
    const { y, from, to } = at(line), k = Math.max(2, Math.round(gap * 0.3)), a = Math.round(y) - k, b = Math.round(y) + k
    if (a < 0 || b >= h) return true
    let diff = 0
    for (let x = from; x < to; x++) diff += data[a * w + x]! - data[b * w + x]!
    return Math.abs(diff) / Math.max(1, to - from) > EDGE
  }
  const out = [...lines]
  while (out.length > 4) {
    const gap = (at(out[out.length - 1]!).y - at(out[0]!).y) / (out.length - 1)
    if (edge(out[0]!, gap)) out.shift()
    else if (edge(out[out.length - 1]!, gap)) out.pop()
    else break
  }
  return out
}

/** Whether two lines run over the same stretch. */
const beside = (a: Line, b: Line) => Math.min(a.to, b.to) - Math.max(a.from, b.from) > Math.max(a.to - a.from, b.to - b.from) * 0.7
