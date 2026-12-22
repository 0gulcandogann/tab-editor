/**
 * Finds the moments in a video where the written tab changes, from small grey pictures sampled
 * twice a second. Pure: no video, no canvas.
 *
 * A picture is reduced to its "ink" (strokes that stand out from their surroundings, dark or light)
 * inside the staves (groups of evenly spaced horizontal lines), so hands or a background moving
 * outside them do not matter.
 */
export interface Gray { width: number; height: number; data: Uint8Array }

export interface Kept {
  /** seconds */
  t: number
  how: 'start' | 'page' | 'scroll' | 'line'
  /** scroll distance since the previous kept frame, as a fraction of the width */
  shift: number
  /** 'line': the part that changed, as fractions of the height */
  rows: { top: number; bottom: number } | null
  /** time of an identical earlier frame */
  sameAs: number | null
}

interface Band { top: number; bottom: number; lines: number[] }
interface View { w: number; h: number; ink: Uint8Array; near: Uint8Array; bands: Band[]; amount: number; cols: Float32Array | null }

const CELLS = 32
/** A change this narrow (in cells of the width) is a playhead or a highlighted note. */
const NARROW = 4
/** A stroke differs from its surroundings by this share of the local contrast; paper beside it does not. */
const STROKE = 0.45
const MIN_CONTRAST = 40
const BINS = 14
const MIN_LINES = 4
/** Keep a new frame once a scrolling tab has moved this far, so neighbours overlap. */
const SCROLL_KEEP = 0.4
const SCROLL_MAX = 0.55

/** The smallest or largest value in the square around each pixel. */
function spread(data: Uint8Array, w: number, h: number, rad: number, pick: (a: number, b: number) => number): Uint8Array {
  const across = new Uint8Array(w * h), out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = data[y * w + x]!
    for (let i = Math.max(0, x - rad); i <= Math.min(w - 1, x + rad); i++) v = pick(v, data[y * w + i]!)
    across[y * w + x] = v
  }
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let v = across[y * w + x]!
    for (let j = Math.max(0, y - rad); j <= Math.min(h - 1, y + rad); j++) v = pick(v, across[j * w + x]!)
    out[y * w + x] = v
  }
  return out
}

function look(g: Gray): View {
  const { width: w, height: h, data } = g
  const sum = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) {
    row += data[y * w + x]!
    sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1]! + row
  }
  const rad = Math.max(3, Math.round(w / 64))
  const low = spread(data, w, h, rad, Math.min), high = spread(data, w, h, rad, Math.max)
  const ink = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - rad), y1 = Math.min(h, y + rad + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - rad), x1 = Math.min(w, x + rad + 1)
      const mean = (sum[y1 * (w + 1) + x1]! - sum[y0 * (w + 1) + x1]! - sum[y1 * (w + 1) + x0]! + sum[y0 * (w + 1) + x0]!) / ((x1 - x0) * (y1 - y0))
      const contrast = high[y * w + x]! - low[y * w + x]!
      if (contrast >= MIN_CONTRAST && Math.abs(data[y * w + x]! - mean) > contrast * STROKE) ink[y * w + x] = 1
    }
  }
  const bands = findBands(ink, w, h)
  const near = new Uint8Array(w * h) // ink grown by one pixel: small shakes are not changes
  let amount = 0
  const lineRow = rowsOnLines(bands)
  for (const b of regions(bands, h)) for (let y = b.top; y < b.bottom; y++) if (!lineRow.has(y)) for (let x = 0; x < w; x++) if (ink[y * w + x]) amount++
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) {
    for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) near[j * w + i] = 1
  }
  return { w, h, ink, near, bands, amount, cols: null }
}

/** Staves: runs of at least four long horizontal lines at even distances. */
function findBands(ink: Uint8Array, w: number, h: number): Band[] {
  const lines: number[] = []
  for (let y = 0, from = -1; y <= h; y++) {
    let n = 0
    if (y < h) for (let x = 0; x < w; x++) n += ink[y * w + x]!
    const line = n > w * 0.4
    if (line && from < 0) from = y
    if (!line && from >= 0) {
      if (y - from <= Math.max(4, h / 30)) lines.push((from + y - 1) / 2)
      from = -1
    }
  }
  const groups: number[][] = []
  for (const y of lines) {
    const g = groups[groups.length - 1]
    const gap = g && g.length > 1 ? (g[g.length - 1]! - g[0]!) / (g.length - 1) : null
    const d = g ? y - g[g.length - 1]! : 0
    if (g && (gap === null ? d < h / 6 : Math.abs(d - gap) <= Math.max(2, gap * 0.35))) g.push(y)
    else groups.push([y])
  }
  const staves = groups.filter(g => g.length >= MIN_LINES)
  return staves.map((g, i) => {
    const gap = (g[g.length - 1]! - g[0]!) / (g.length - 1)
    const above = staves[i - 1], below = staves[i + 1]
    // room for bends and P.M. above, but never into the neighbouring staff
    const top = Math.max(above ? (above[above.length - 1]! + g[0]!) / 2 : 0, g[0]! - 3 * gap)
    const bottom = Math.min(below ? (g[g.length - 1]! + below[0]!) / 2 : h, g[g.length - 1]! + 2 * gap)
    return { top: Math.floor(top), bottom: Math.ceil(bottom), lines: g }
  })
}

/** Rows of the string lines. A number interrupts its line, so line ink says nothing about the notes. */
const rowsOnLines = (bands: Band[]) => new Set(bands.flatMap(b => {
  const gap = (b.lines[b.lines.length - 1]! - b.lines[0]!) / (b.lines.length - 1)
  const soft = gap >= 8 ? 1 : 0 // a scaled-down line blurs into the rows beside it
  return b.lines.flatMap(l => Array.from({ length: Math.ceil(l) - Math.floor(l) + 1 + 2 * soft }, (_, i) => Math.floor(l) - soft + i))
}))

/** Where to compare: the staves only, one line-gap around them; the whole picture when there are none. */
function regions(bands: Band[], h: number): { top: number; bottom: number }[] {
  if (!bands.length) return [{ top: 0, bottom: h }]
  return bands.map(b => {
    const gap = (b.lines[b.lines.length - 1]! - b.lines[0]!) / (b.lines.length - 1)
    return { top: Math.max(b.top, Math.floor(b.lines[0]! - gap)), bottom: Math.min(b.bottom, Math.ceil(b.lines[b.lines.length - 1]! + gap)) }
  })
}

/** Per column, how much ink lies in each part of the staves' height, without the lines themselves. */
function columns(v: View): Float32Array {
  if (v.cols) return v.cols
  const rows: number[] = []
  const onLine = rowsOnLines(v.bands)
  for (const r of regions(v.bands, v.h)) for (let y = r.top; y < r.bottom; y++) if (!onLine.has(y)) rows.push(y)
  const cols = new Float32Array(v.w * BINS)
  rows.forEach((y, i) => {
    const bin = Math.min(BINS - 1, Math.floor(i * BINS / rows.length))
    for (let x = 0; x < v.w; x++) if (v.ink[y * v.w + x]) for (let k = -1; k <= 1; k++) {
      const c = x + k
      if (c >= 0 && c < v.w) cols[c * BINS + bin]! += k ? 0.5 : 1
    }
  })
  return (v.cols = cols)
}

/** How far the tab moved left between two views, in pixels, or null when it did not simply move. */
function moved(a: View, b: View): number | null {
  if (a.bands.length !== b.bands.length) return null
  const ca = columns(a), cb = columns(b), w = a.w
  const score = (s: number) => {
    let diff = 0, all = 0
    const edge = Math.round(w * 0.03) // things fixed at the edges (string names) do not scroll
    for (let x = edge; x + s < w - edge; x++) for (let k = 0; k < BINS; k++) {
      const p = ca[(x + s) * BINS + k]!, q = cb[x * BINS + k]!
      diff += Math.abs(p - q); all += p + q
    }
    return all < 60 ? 0 : 1 - diff / all
  }
  let best = 0, at = 0
  for (let s = 1; s <= w * SCROLL_MAX; s++) {
    const v = score(s)
    if (v > best + 0.02) { best = v; at = s }
  }
  // the exact peak may sit just after a near-tie
  for (let s = Math.max(1, at - 2); s <= at + 2; s++) { const v = score(s); if (v > best) { best = v; at = s } }
  return best > 0.6 && best > score(0) + 0.15 ? at : null
}

type Relation = { kind: 'same' } | { kind: 'more' } | { kind: 'moved'; by: number } | { kind: 'changed'; bands: number[]; all: boolean }

function changedCells(a: View, b: View, r: { top: number; bottom: number }): { gone: number; added: number } {
  const w = a.w, gone = new Uint16Array(CELLS), added = new Uint16Array(CELLS)
  const onLine = rowsOnLines([...a.bands, ...b.bands])
  for (let y = r.top; y < r.bottom; y++) if (!onLine.has(y)) for (let x = 0; x < w; x++) {
    const i = y * w + x, c = Math.floor(x * CELLS / w)
    if (a.ink[i] && !b.near[i]) gone[c]!++
    if (b.ink[i] && !a.near[i]) added[c]!++
  }
  const min = Math.max(4, w / 80)
  return { gone: gone.filter(n => n >= min).length, added: added.filter(n => n >= min).length }
}

function relate(a: View, b: View): Relation {
  const none = b.bands.map((_, i) => i)
  const sameLayout = a.bands.length === b.bands.length && a.bands.every((p, i) => Math.abs(p.lines[0]! - b.bands[i]!.lines[0]!) <= 3)
  if (!sameLayout) return { kind: 'changed', bands: none, all: true }
  const cells = regions(b.bands, b.h).map(r => changedCells(a, b, r))
  const replaced = cells.flatMap((c, i) => (c.gone > NARROW ? [i] : []))
  if (!replaced.length) {
    const added = cells.reduce((n, c) => n + c.added, 0)
    return added > 0 && b.amount > a.amount * 1.01 ? { kind: 'more' } : { kind: 'same' }
  }
  const by = moved(a, b)
  if (by !== null) return { kind: 'moved', by }
  return { kind: 'changed', bands: replaced, all: replaced.length === cells.length }
}

export function createDetector(): { push(t: number, g: Gray): void; finish(): Kept[] } {
  interface Entry { kept: Kept; view: View }
  const entries: Entry[] = []
  /** the last view that counts, and how far it has scrolled from the last kept frame */
  let stable: { t: number; view: View } | null = null
  let scrolled = 0
  let prev: { t: number; view: View } | null = null
  let more: { t: number; view: View } | null = null

  const keep = (t: number, view: View, how: Kept['how'], shift = 0, rows: Kept['rows'] = null) => {
    entries.push({ kept: { t, how, shift, rows, sameAs: null }, view })
    stable = { t, view }
    scrolled = 0
    more = null
  }
  const commitMore = () => {
    if (!more) return
    stable = more
    const last = entries[entries.length - 1]!
    if (scrolled === 0) { last.kept.t = more.t; last.view = more.view }
    more = null
  }
  const flushScroll = () => {
    if (stable && scrolled > stable.view.w * 0.02) keep(stable.t, stable.view, 'scroll', scrolled / stable.view.w)
  }

  return {
    push(t, g) {
      const view = look(g)
      const before = prev
      prev = { t, view }
      if (!stable) { keep(t, view, 'start'); return }
      // added ink counts once the next sample agrees; a fade passes through such states too
      if (more) {
        const r = relate(more.view, view).kind
        if (r === 'same' || r === 'more') commitMore()
        else more = null
      }
      const r = relate(stable.view, view)
      if (r.kind === 'same') return
      if (r.kind === 'more') { more = { t, view }; return }
      if (r.kind === 'moved') {
        const w = view.w
        if (scrolled > 0 && scrolled + r.by > w * SCROLL_MAX) flushScroll()
        scrolled += r.by
        stable = { t, view }
        if (scrolled >= w * SCROLL_KEEP) keep(t, view, 'scroll', scrolled / w)
        return
      }
      // a new page counts once two samples agree on it
      if (!before) return
      const still = relate(before.view, view).kind
      if (still !== 'same' && still !== 'more') return
      flushScroll()
      if (r.all) { keep(t, view, 'page'); return }
      const at = r.bands.map(i => view.bands[i]!)
      keep(t, view, 'line', 0, { top: Math.min(...at.map(b => b.top)) / view.h, bottom: Math.max(...at.map(b => b.bottom)) / view.h })
    },
    finish() {
      if (!entries.length) return []
      commitMore()
      flushScroll()
      const withTab = entries.filter(e => e.view.bands.length)
      const list = withTab.length ? withTab : entries
      list.forEach((e, i) => {
        if (e.kept.how !== 'page') return
        const twin = list.slice(0, i).find(p => p.kept.how !== 'scroll' && p.kept.how !== 'line' && relate(p.view, e.view).kind === 'same')
        if (twin) e.kept.sameAs = twin.kept.sameAs ?? twin.kept.t
      })
      return list.map(e => e.kept)
    },
  }
}
