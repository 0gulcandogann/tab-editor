/**
 * A scrolling tab is one long strip seen through a window. This works out how to put the strip back
 * together from the moments of the video, and cuts it into wide pictures: fewer to read, and no bar
 * is lost between two of them. Pure: the drawing is in source.ts.
 */
import type { Kept } from './detect'

/** A slice of one moment: `from`-`to` of the window goes to `x` in the picture, all in window widths. */
export interface Slice { t: number; from: number; to: number; x: number }

export interface Strip {
  /** width of the picture, in window widths */
  width: number
  slices: Slice[]
  /** time of the last slice */
  until: number
}

/** Bars up to this wide (in window widths) are whole in at least one of two neighbouring pictures. */
const OVERLAP = 0.6
/** Moments closer together than this are left out: fewer seams. */
const APART = 0.2

export interface StripOptions {
  /** how many window widths fit in one picture */
  wide: number
  /** places in the window (0-1) where something stands still over the tab, such as a playhead */
  fixed: number[]
  rows: Kept['rows']
}

/** Replaces every scrolling run by pictures of the strip; other frames stay as they are. */
export function toStrips(kept: Kept[], o: StripOptions): Kept[] {
  const out: Kept[] = []
  for (let i = 0; i < kept.length;) {
    let end = i + 1
    while (end < kept.length && kept[end]!.how === 'scroll') end++
    const run = kept.slice(i, end)
    i = end
    if (run.length === 1) out.push(run[0]!)
    else out.push(...cut(run, o))
  }
  return out
}

/** As few pictures as `most` when that can be: takes the first of `wides` (largest numbers first) that does. */
export function toFewStrips(kept: Kept[], o: Omit<StripOptions, 'wide'>, wides: number[], most: number): Kept[] {
  let out = kept
  for (const wide of wides) {
    out = toStrips(kept, { ...o, wide })
    if (out.length <= most) break
  }
  return out
}

function cut(run: Kept[], o: StripOptions): Kept[] {
  let at = 0
  const starts = run.map(k => (at += k.how === 'scroll' ? k.shift : 0))
  const all = run.flatMap((k, i) => [{ t: k.t, at: starts[i]! }, ...(k.track ?? []).map(p => ({ t: p.t, at: starts[i]! + p.at }))]).sort((a, b) => a.at - b.at || a.t - b.t)
  const last = all[all.length - 1]!
  const moments = [all[0]!]
  for (const [i, m] of all.entries()) {
    const have = moments[moments.length - 1]!.at
    // take the last moment before the gap would get too large
    if (m.at > have && (m.at - have >= APART || (all[i + 1]?.at ?? m.at) - have > APART * 1.5)) moments.push(m)
  }
  if (last.at > moments[moments.length - 1]!.at) moments.push(last)

  const widest = moments.reduce((w, m, i) => (i ? Math.max(w, m.at - moments[i - 1]!.at) : w), 0)
  const room = (c: number) => Math.min(...o.fixed.map(f => Math.abs(f - c)), 1)
  // use the part of the window that is farthest from a playhead, a little to the right by default
  const look = [0.6, 0.5, 0.7, 0.4, 0.8, 0.3].reduce((best, c) => (room(best) > widest / 2 + 0.03 || room(c) <= room(best) ? best : c))
  const slices: Slice[] = moments.map((m, i) => {
    const from = i ? look - (m.at - moments[i - 1]!.at) / 2 : 0
    const to = i < moments.length - 1 ? look + (moments[i + 1]!.at - m.at) / 2 : 1
    return { t: m.t, from, to, x: m.at + from }
  })

  const total = last.at + 1, width = Math.min(total, Math.max(1, o.wide))
  const step = width - Math.min(OVERLAP, width / 2)
  const count = total - width < 0.01 ? 1 : Math.ceil((total - width) / step - 1e-6) + 1
  const every = count > 1 ? (total - width) / (count - 1) : 0
  return Array.from({ length: count }, (_, n): Kept => {
    const left = n * every, right = left + width
    const mine = slices.flatMap(s => {
      const from = s.from + Math.max(0, left - s.x), to = s.to - Math.max(0, s.x + s.to - s.from - right)
      return to - from > 1e-6 ? [{ t: s.t, from, to, x: s.x + from - s.from - left }] : []
    })
    const seen = run.filter((_, i) => starts[i]! < right - 0.01 && starts[i]! + 1 > left + 0.01)
    return {
      t: mine[0]!.t, how: n ? 'scroll' : run[0]!.how, shift: n ? every / width : 0, rows: o.rows,
      sameAs: seen.every(k => k.sameAs !== null) ? seen[0]!.sameAs : null,
      strip: { width, slices: mine, until: Math.max(...mine.map(s => s.t)) },
    }
  })
}
