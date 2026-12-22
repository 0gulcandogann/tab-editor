/**
 * Finds the moments in a video where the written tab changes, from small grey pictures sampled
 * twice a second. Pure: no video, no canvas.
 *
 * A picture is reduced to its "ink" (strokes that stand out from their surroundings, dark or light)
 * inside the staves (groups of evenly spaced horizontal lines), so hands or a background moving
 * outside them do not matter.
 */
import { withoutEdges } from './locate'
import type { Strip } from './strip'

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
  /** the page was still filling in shortly before `t`, so a slightly later moment may show more */
  grew?: true
  /** where the window was at the moments after this one, up to the next frame: distance in widths */
  track?: { t: number; at: number }[]
  /** a picture put together from several moments of a scroll (see strip.ts) */
  strip?: Strip
}

interface Band { top: number; bottom: number; lines: number[] }
interface View { w: number; h: number; data: Uint8Array; ink: Uint8Array; near: Uint8Array;
  /** how far each pixel stands out from its surroundings */
  strength: Uint8Array; bands: Band[]; amount: number; tall: Uint8Array | null }

const CELLS = 32
/** Ink over this share of a staff's height in one cell is a playhead or a bar line, not a note. */
const TALL = 0.6
/** Below this likeness a number is another number. */
const ALIKE = 0.92
/** A picture is still while its strokes keep this share of their strength; below it, it is fading. */
const STEADY = 0.93
/** A stroke differs from its surroundings by this share of the local contrast; paper beside it does not. */
const STROKE = 0.45
const MIN_CONTRAST = 40
/** A string differs from the paper beside it by at least this much (0-255). */
const FAINT = 6
const BINS = 14
const MIN_LINES = 4
/** Keep a new frame once a scrolling tab has moved this far, so neighbours overlap. */
const SCROLL_KEEP = 0.3
const SCROLL_MAX = 0.55

/** The smallest or largest value in the square around each pixel, in the same time for any size. */
function spread(data: Uint8Array, w: number, h: number, rad: number, pick: (a: number, b: number) => number): Uint8Array {
  const out = data.slice(), size = 2 * rad + 1
  // van Herk: the best of a window is the best of the end of one block and the start of the next
  const line = (start: number, step: number, n: number) => {
    const from = new Uint8Array(n), back = new Uint8Array(n)
    for (let i = 0; i < n; i++) { const v = out[start + i * step]!; from[i] = i % size ? pick(from[i - 1]!, v) : v }
    for (let i = n - 1; i >= 0; i--) { const v = out[start + i * step]!; back[i] = i === n - 1 || i % size === size - 1 ? v : pick(back[i + 1]!, v) }
    for (let i = 0; i < n; i++) {
      const a = Math.max(0, i - rad), b = Math.min(n - 1, i + rad)
      // at the edges the window is shorter and may lie in one block
      if (Math.floor(a / size) === Math.floor(b / size)) out[start + i * step] = a % size === 0 ? from[b]! : back[a]!
      else out[start + i * step] = pick(back[a]!, from[b]!)
    }
  }
  for (let y = 0; y < h; y++) line(y * w, 1, w)
  for (let x = 0; x < w; x++) line(x, w, h)
  return out
}

export function look(g: Gray, known: Band[] = []): View {
  const { width: w, height: h, data } = g
  const sum = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) for (let x = 0, row = 0; x < w; x++) {
    row += data[y * w + x]!
    sum[(y + 1) * (w + 1) + x + 1] = sum[y * (w + 1) + x + 1]! + row
  }
  const rad = Math.max(3, Math.round(w / 64))
  const low = spread(data, w, h, rad, Math.min), high = spread(data, w, h, rad, Math.max)
  const ink = new Uint8Array(w * h), strength = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) {
    const y0 = Math.max(0, y - rad), y1 = Math.min(h, y + rad + 1)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - rad), x1 = Math.min(w, x + rad + 1)
      const mean = (sum[y1 * (w + 1) + x1]! - sum[y0 * (w + 1) + x1]! - sum[y1 * (w + 1) + x0]! + sum[y0 * (w + 1) + x0]!) / ((x1 - x0) * (y1 - y0))
      const off = Math.abs(data[y * w + x]! - mean)
      strength[y * w + x] = off
      const contrast = high[y * w + x]! - low[y * w + x]!
      if (contrast >= MIN_CONTRAST && off > contrast * STROKE) ink[y * w + x] = 1
    }
  }
  const bands = findBands(data, ink, w, h, known)
  const near = new Uint8Array(w * h) // ink grown by one pixel: small shakes are not changes
  let amount = 0
  const lineRow = rowsOnLines(bands)
  for (const b of regions(bands, h)) for (let y = b.top; y < b.bottom; y++) if (!lineRow.has(y)) for (let x = 0; x < w; x++) if (ink[y * w + x]) amount++
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (ink[y * w + x]) {
    for (let j = Math.max(0, y - 1); j <= Math.min(h - 1, y + 1); j++) for (let i = Math.max(0, x - 1); i <= Math.min(w - 1, x + 1); i++) near[j * w + i] = 1
  }
  return { w, h, data, ink, near, strength, bands, amount, tall: null }
}

/** Staves: runs of at least four long horizontal lines at even distances. */
function findBands(data: Uint8Array, ink: Uint8Array, w: number, h: number, known: Band[]): Band[] {
  // A string is drawn as a line, or in a text tab as a row of dashes: then the small gaps count too.
  const solid = (y: number) => { let n = 0; for (let x = 0; x < w; x++) n += ink[y * w + x]!; return n > w * 0.4 }
  const dashed = (y: number) => {
    let n = 0, last = -9
    for (let x = 0; x < w; x++) if (ink[y * w + x]) { n += x - last <= 4 ? x - last : 1; last = x }
    return n > w * 0.5
  }
  const runs = (is: (y: number) => boolean, thick: number) => {
    const found: number[] = []
    for (let y = 0, from = -1; y <= h; y++) {
      const line = y < h && is(y)
      if (line && from < 0) from = y
      if (!line && from >= 0) {
        if (y - from <= thick) found.push((from + y - 1) / 2)
        from = -1
      }
    }
    return found
  }
  // Strings are often drawn faintly beside bright numbers. What gives them away is not their strength
  // but that most of the row differs a little, and in the same direction, from the rows above and below.
  const evenness = (y: number) => {
    if (y < 2 || y >= h - 2) return 0
    let up = 0, down = 0
    for (let x = 0; x < w; x++) {
      const i = y * w + x, v = data[i]!, a = data[i - 2 * w]!, b = data[i + 2 * w]!
      if (v > a + FAINT && v > b + FAINT) up++
      else if (v < a - FAINT && v < b - FAINT) down++
    }
    return Math.max(up, down) / w
  }
  const faint = (y: number) => evenness(y) > 0.5
  const lines = (staves: number[][]) => staves.reduce((n, g) => n + g.length, 0)
  const found = [runs(solid, Math.max(4, h / 30)), runs(faint, 3), runs(dashed, 3)].map(r => evenly(r, h).map(lines => withoutEdges(lines, { width: w, height: h, data }, y => ({ y, from: 0, to: w }))))
    .reduce((best, staves) => (lines(staves) > lines(best) ? staves : best))
  // The staves of a video stay where they are: where they were a moment ago, half the evidence is enough.
  const were = known.map(b => b.lines)
  if (lines(were) > lines(found) && were.every(g => g.filter(l => Math.max(evenness(Math.floor(l)), evenness(Math.ceil(l)), evenness(Math.floor(l) - 1), evenness(Math.ceil(l) + 1)) > 0.25).length >= g.length - 1)) return known
  return bandsOf(found, h)
}

/** Groups of at least four lines at even distances. */
function evenly(lines: number[], h: number): number[][] {
  const groups: number[][] = []
  for (const y of lines) {
    const g = groups[groups.length - 1]
    const gap = g && g.length > 1 ? (g[g.length - 1]! - g[0]!) / (g.length - 1) : null
    const d = g ? y - g[g.length - 1]! : 0
    if (g && (gap === null ? d < h / 6 : Math.abs(d - gap) <= Math.max(2, gap * 0.35))) g.push(y)
    else groups.push([y])
  }
  return groups.filter(g => g.length >= MIN_LINES)
}

function bandsOf(staves: number[][], h: number): Band[] {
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

/** Per column, how much ink lies in each part of the staves' height, without the lines and without what stands still. */
function columns(v: View, still: Uint8Array): Float32Array {
  const rows: number[] = []
  const onLine = rowsOnLines(v.bands)
  for (const r of regions(v.bands, v.h)) for (let y = r.top; y < r.bottom; y++) if (!onLine.has(y)) rows.push(y)
  const cols = new Float32Array(v.w * BINS)
  rows.forEach((y, i) => {
    const bin = Math.min(BINS - 1, Math.floor(i * BINS / rows.length))
    for (let x = 0; x < v.w; x++) if (v.ink[y * v.w + x] && !still[x]) for (let k = -1; k <= 1; k++) {
      const c = x + k
      if (c >= 0 && c < v.w) cols[c * BINS + bin]! += k ? 0.5 : 1
    }
  })
  return cols
}

/** Columns that are inked over most of the staves' height: a playhead or a bar line. */
function tallColumns(v: View): Uint8Array {
  if (v.tall) return v.tall
  const n = new Uint16Array(v.w), onLine = rowsOnLines(v.bands)
  let rows = 0
  for (const r of regions(v.bands, v.h)) for (let y = r.top; y < r.bottom; y++) if (!onLine.has(y)) {
    rows++
    for (let x = 0; x < v.w; x++) n[x]! += v.ink[y * v.w + x]!
  }
  return (v.tall = Uint8Array.from(n, c => (c > rows * TALL ? 1 : 0)))
}

/** The mean brightness of each column between the strings. */
function columnLight(v: View): Float64Array {
  const sum = new Float64Array(v.w), onLine = rowsOnLines(v.bands)
  let rows = 0
  for (const r of regions(v.bands, v.h)) for (let y = r.top; y < r.bottom; y++) if (!onLine.has(y)) {
    rows++
    for (let x = 0; x < v.w; x++) sum[x]! += v.data[y * v.w + x]!
  }
  return sum.map(n => n / Math.max(1, rows))
}

/** Over a scroll every column averages out to the same; one that does not has something standing over it. */
function oddOnes(light: number[]): number[] {
  const middle = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]!
  const usual = middle(light), spread = middle(light.map(v => Math.abs(v - usual)))
  return light.flatMap((v, x) => (Math.abs(v - usual) > Math.max(12, spread * 5) ? [x] : []))
}

/** Columns where the same tall thing is in both views: it lies over the tab and does not scroll with it. */
function standing(a: View, b: View): Uint8Array {
  const ta = tallColumns(a), tb = tallColumns(b), out = new Uint8Array(a.w)
  for (let x = 0; x < a.w; x++) if (ta[x] && tb[x]) for (let k = -3; k <= 3; k++) if (x + k >= 0 && x + k < a.w) out[x + k] = 1
  return out
}

/** How far the tab moved left between two views, in pixels, or null when it did not simply move. */
function moved(a: View, b: View, expected: number | null = null): number | null {
  if (a.bands.length !== b.bands.length) return null
  const still = standing(a, b), ca = columns(a, still), cb = columns(b, still), w = a.w
  const edge = Math.round(w * 0.03) // things fixed at the edges (string names) do not scroll
  const score = (s: number) => {
    let diff = 0, all = 0
    for (let x = edge; x + s < w - edge; x++) if (!still[x] && !still[x + s]) for (let k = 0; k < BINS; k++) {
      const p = ca[(x + s) * BINS + k]!, q = cb[x * BINS + k]!
      diff += Math.abs(p - q); all += p + q
    }
    return all < 60 ? 0 : 1 - diff / all
  }
  const scores = Array.from({ length: Math.floor(w * SCROLL_MAX) + 3 }, (_, s) => score(s))
  let best = 0, at = 0
  // a riff that repeats matches at several distances: the one that keeps the speed is the likely one
  const value = (s: number) => scores[s]! + (expected !== null && Math.abs(s - expected) <= Math.max(3, expected * 0.2) ? 0.08 : 0)
  for (let s = 1; s <= w * SCROLL_MAX; s++) if (value(s) > best + 0.02) { best = value(s); at = s }
  // the exact peak may sit just after a near-tie
  for (let s = Math.max(1, at - 2), top = at + 2; s <= top; s++) if (value(s) > best) { best = value(s); at = s }
  return scores[at]! > 0.5 && scores[at]! > scores[0]! + 0.15 && overlays(a, b, at, still) ? at : null
}

/** Whether the strokes themselves line up after the shift, not just how much ink there is where. */
const overlays = (a: View, b: View, by: number, still: Uint8Array): boolean => alignment(a, b, by, still) > 0.7

/** The share of the strokes that line up after a shift. The whole tab may also have moved a little up or down. */
function alignment(a: View, b: View, by: number, still: Uint8Array, from = 0): number {
  // `from`: the share of what both show that is left out at the left
  const w = a.w, edge = Math.round(w * 0.03), start = edge + Math.round((w - 2 * edge - by) * from)
  const down = a.bands.length && b.bands.length ? Math.round(b.bands[0]!.lines[0]! - a.bands[0]!.lines[0]!) : 0
  const onLine = rowsOnLines(b.bands), wasOnLine = rowsOnLines(a.bands)
  let all = 0, hit = 0
  for (const r of regions(b.bands, b.h)) for (let y = r.top; y < r.bottom; y++) {
    if (onLine.has(y) || wasOnLine.has(y - down) || y - down < 0 || y - down >= a.h) continue
    for (let x = start; x + by < w - edge; x++) {
      if (still[x] || still[x + by]) continue
      const p = (y - down) * w + x + by, q = y * w + x
      if (a.ink[p]) { all++; hit += b.near[q]! }
      if (b.ink[q]) { all++; hit += a.near[p]! }
    }
  }
  return all ? hit / all : 0
}

/** Whether `b` cannot be what comes `by` pixels after `a`: the video was cut or starts over. */
function jumped(a: View, b: View, by: number): boolean {
  if (by > a.w * SCROLL_MAX) return false // too little of `a` is left to tell
  const still = standing(a, b), near = Math.max(4, Math.round(by * 0.3))
  for (let s = Math.max(0, by - near); s <= by + near; s++) if (alignment(a, b, s, still) > 0.5) return false
  return true
}

type Relation = { kind: 'same' } | { kind: 'more' } | { kind: 'moved'; by: number } | { kind: 'changed'; bands: number[]; all: boolean }

interface Box { left: number; right: number; top: number; bottom: number; ink: number }

/** The numbers of a staff: ink on or beside a string, cut out string by string. */
function numbers(v: View, r: { top: number; bottom: number }): Box[] {
  const band = v.bands.find(b => b.lines[0]! >= r.top && b.lines[0]! < r.bottom)
  if (!band) return []
  const onLine = rowsOnLines([band]), half = (band.lines[band.lines.length - 1]! - band.lines[0]!) / (band.lines.length - 1) / 2
  return band.lines.flatMap(l => {
    const top = Math.max(0, Math.ceil(l - half)), bottom = Math.min(v.h, Math.floor(l + half) + 1), found: Box[] = []
    let box: Box | null = null
    for (let x = 0; x < v.w; x++) {
      let n = 0
      for (let y = top; y < bottom; y++) if (!onLine.has(y)) n += v.ink[y * v.w + x]!
      if (!n) continue
      if (box && x - box.right <= 2) { box.right = x; box.ink += n } else found.push((box = { left: x, right: x, top, bottom, ink: n }))
    }
    return found.filter(b => b.right - b.left >= 2) // thinner is a bar line
  })
}

/** How much a box looks alike in both views, 0 to 1, whatever its brightness; a shake of one pixel is allowed. */
function alike(a: View, b: View, box: Box): number {
  let best = 0
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    let n = 0, sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0
    for (let y = Math.max(1, box.top); y < Math.min(a.h - 1, box.bottom); y++) for (let x = Math.max(1, box.left - 1); x < Math.min(a.w - 1, box.right + 2); x++) {
      const p = a.data[y * a.w + x]!, q = b.data[(y + dy) * a.w + x + dx]!
      n++; sa += p; sb += q; saa += p * p; sbb += q * q; sab += p * q
    }
    const va = n * saa - sa * sa, vb = n * sbb - sb * sb
    if (va > 0 && vb > 0) best = Math.max(best, Math.abs(n * sab - sa * sb) / Math.sqrt(va * vb))
  }
  return best
}

interface Difference {
  /** separate places where ink went away or came, playheads left out */
  gone: number
  added: number
  /** share of the old ink that went away */
  share: number
}

function difference(a: View, b: View, r: { top: number; bottom: number }, min = Math.max(4, a.w / 80)): Difference {
  const w = a.w, onLine = rowsOnLines([...a.bands, ...b.bands])
  const cells = () => ({ px: new Uint16Array(CELLS), rows: new Uint16Array(CELLS) })
  const gone = cells(), added = cells(), old = cells()
  let rows = 0
  for (let y = r.top; y < r.bottom; y++) if (!onLine.has(y)) {
    rows++
    const g = new Uint8Array(CELLS), n = new Uint8Array(CELLS), o = new Uint8Array(CELLS)
    for (let x = 0; x < w; x++) {
      const i = y * w + x, c = Math.floor(x * CELLS / w)
      if (a.ink[i]) { old.px[c]!++; o[c] = 1 }
      if (a.ink[i] && !b.near[i]) { gone.px[c]!++; g[c] = 1 }
      if (b.ink[i] && !a.near[i]) { added.px[c]!++; n[c] = 1 }
    }
    for (let c = 0; c < CELLS; c++) { gone.rows[c]! += g[c]!; added.rows[c]! += n[c]!; old.rows[c]! += o[c]! }
  }
  const places = (d: ReturnType<typeof cells>) => {
    const tall = [...d.rows].map(n => n > rows * TALL)
    // many tall cells are chords, not a playhead
    const skip = tall.filter(Boolean).length <= 3 ? tall : tall.map(() => false)
    const hit = [...d.px].map((n, c) => n >= min && !skip[c])
    return { hit, skip, groups: hit.filter((v, c) => v && !hit[c - 1]).length }
  }
  const g = places(gone), n = places(added)
  // another number in the same place shares most of its ink with the old one, so numbers are compared as pictures
  const boxes = numbers(a, r), other = boxes.filter(box => alike(a, b, box) < ALIKE)
  let otherInk = 0, boxInk = 0
  for (const box of boxes) boxInk += box.ink
  for (const box of other) {
    const c = Math.floor((box.left + box.right) / 2 * CELLS / w)
    if (g.skip[c]) continue
    otherInk += box.ink
    g.hit[c] = true
  }
  g.groups = g.hit.filter((v, c) => v && !g.hit[c - 1]).length
  let lost = 0, all = 0
  // bar lines stay when the notes change, so they do not count as old ink
  for (let c = 0; c < CELLS; c++) if (!g.skip[c] && old.rows[c]! <= rows * TALL) { lost += g.hit[c] ? gone.px[c]! : 0; all += old.px[c]! }
  return { gone: g.groups, added: n.groups, share: Math.max(all ? lost / all : 0, boxInk ? otherInk / boxInk : 0) }
}

const sameStaves = (a: View, b: View) =>
  a.bands.length === b.bands.length && a.bands.every((p, i) => Math.abs(p.lines[0]! - b.bands[i]!.lines[0]!) <= 3)

function relate(a: View, b: View, expected: number | null = null): Relation {
  if (!sameStaves(a, b)) return { kind: 'changed', bands: b.bands.map((_, i) => i), all: true }
  const parts = regions(b.bands, b.h).map(r => difference(a, b, r))
  // a playhead or a highlight touches two places: where it was and where it is
  const replaced = parts.flatMap((d, i) => (d.gone >= 3 || (d.gone > 0 && d.share > 0.4) ? [i] : []))
  if (!replaced.length) return parts.some(d => d.added > 0) && b.amount > a.amount * 1.01 ? { kind: 'more' } : { kind: 'same' }
  const by = moved(a, b, expected)
  if (by !== null) return { kind: 'moved', by }
  return { kind: 'changed', bands: replaced, all: replaced.length === parts.length }
}

/** Whether two views show the same page: stricter than relate, which forgives a playhead. */
function twins(a: View, b: View): boolean {
  return sameStaves(a, b) && regions(b.bands, b.h).every(r => {
    const d = difference(a, b, r, Math.max(2, a.w / 160))
    return d.gone <= 1 && d.added <= 1 && d.share < 0.15
  })
}

/** How strong the strokes of `page` are in `v`, compared with `page` itself. */
function strengthIn(page: View, v: View): number {
  const onLine = rowsOnLines(page.bands)
  let there = 0, here = 0
  for (const r of regions(page.bands, page.h)) for (let y = r.top; y < r.bottom; y++) if (!onLine.has(y)) {
    for (let i = y * page.w; i < (y + 1) * page.w; i++) if (page.ink[i]) { there += v.strength[i]!; here += page.strength[i]! }
  }
  return here ? there / here : 1
}

/** Whether strokes that were there faintly are getting stronger: the page is still fading in. */
function rising(a: View, b: View): boolean {
  let was = 0, is = 0
  const onLine = rowsOnLines(b.bands)
  for (const r of regions(b.bands, b.h)) for (let y = r.top; y < r.bottom; y++) if (!onLine.has(y)) {
    for (let i = y * b.w; i < (y + 1) * b.w; i++) if (b.ink[i] && a.strength[i]! > b.strength[i]! * 0.25) { was += a.strength[i]!; is += b.strength[i]! }
  }
  return is * STEADY > was
}

/** Whether most of the ink that `b` has over `a` is also in `c`. */
function inkCarriesOn(a: View, b: View, c: View): boolean {
  let added = 0, kept = 0
  for (let i = 0; i < b.ink.length; i++) if (b.ink[i] && !a.near[i]) { added++; kept += c.near[i]! }
  return added > 0 && kept > added / 2
}

/** Whether `v` is a mix of the pages before and after it: a moment of a slow fade. */
function isBlend(before: View, v: View, after: View): boolean {
  let n = 0, d = 0, dd = 0, m = 0, dm = 0, mm = 0
  for (const r of regions(after.bands, after.h)) for (let i = r.top * v.w; i < r.bottom * v.w; i++) {
    const x = before.data[i]! - after.data[i]!, y = v.data[i]! - after.data[i]!
    n++; d += x; dd += x * x; m += y; mm += y * y; dm += x * y
  }
  const vx = dd - d * d / n, vy = mm - m * m / n, xy = dm - d * m / n
  if (vx < n * 20 || vy <= 0) return false // the neighbours are the same page
  const part = xy / vx
  return part > 0.05 && part < 0.95 && xy * xy > 0.9 * vx * vy
}

/** Whether `b` shows the page of `a` with nothing missing, and something added. */
export function isFuller(a: Gray, b: Gray): boolean {
  const from = look(a), to = look(b)
  return relate(from, to).kind === 'more' && strengthIn(from, to) >= STEADY
}

export function createDetector(): {
  push(t: number, g: Gray): void
  finish(): Kept[]
  /** after finish: no staff was found and the picture hardly ever held still */
  restless(): boolean
  /** after finish: how often the tab moved in a way that could not be followed, 0-1 */
  lost(): number
  /** after finish: the times at which staves were seen */
  seen(): number[]
  /** after finish: the distance between strings and the places of still things over a scroll, in widths; the staves' rows */
  layout(): { strings: number; gap: number | null; fixed: number[]; rows: Kept['rows'] }
} {
  interface Entry { kept: Kept; view: View }
  const entries: Entry[] = []
  /** the last view that counts, and how far it has scrolled from the last kept frame */
  let stable: { t: number; view: View } | null = null
  let scrolled = 0
  let prev: { t: number; view: View } | null = null
  let more: { t: number; view: View } | null = null
  let samples = 0, unsettled = 0, staves = false, lost = 0
  /** pixels a second of the scroll that is going on, and when it was last seen */
  let speed: { by: number; t: number } | null = null
  let waiting = 0
  /** sum of the brightness of each column between the strings, while the tab scrolls */
  let light: Float64Array | null = null, lit = 0
  let shape: View | null = null
  const withStaves: number[] = []
  /** the highest and lowest string over the whole video */
  let highest = Infinity, lowest = 0

  const keep = (t: number, view: View, how: Kept['how'], shift = 0, rows: Kept['rows'] = null) => {
    entries.push({ kept: { t, how, shift, rows, sameAs: null }, view })
    stable = { t, view }
    scrolled = 0
    more = null
    waiting = 0
    if (how !== 'scroll') speed = null
  }
  const commitMore = () => {
    if (!more) return
    stable = more
    const last = entries[entries.length - 1]!
    if (scrolled === 0) { last.kept.t = more.t; last.kept.grew = true; last.view = more.view }
    more = null
  }
  const flushScroll = () => {
    if (stable && scrolled > stable.view.w * 0.02) keep(stable.t, stable.view, 'scroll', scrolled / stable.view.w)
  }

  const follow = (t: number, view: View, by: number) => {
    const w = view.w
    if (scrolled > 0 && scrolled + by > w * SCROLL_MAX) flushScroll()
    scrolled += by
    if (by > 0) speed = { by: by / (t - stable!.t), t }
    light ??= new Float64Array(w)
    lit++
    columnLight(view).forEach((v, x) => { light![x]! += v })
    stable = { t, view }
    waiting = 0
    if (scrolled >= w * SCROLL_KEEP) { keep(t, view, 'scroll', scrolled / w); return }
    const last = entries[entries.length - 1]!.kept
    ;(last.track ??= []).push({ t, at: scrolled / w })
  }

  return {
    push(t, g) {
      const view = look(g, shape && shape.w === g.width && shape.h === g.height ? shape.bands : [])
      if (view.bands.length) shape = view
      if (view.bands.length) {
        withStaves.push(t)
        highest = Math.min(highest, view.bands[0]!.lines[0]!)
        lowest = Math.max(lowest, view.bands[view.bands.length - 1]!.lines.at(-1)!)
      }
      const before = prev
      prev = { t, view }
      samples++
      if (view.bands.length) staves = true
      if (!stable) { keep(t, view, 'start'); return }
      // Added ink counts once the next sample shows it was not the next page fading in.
      if (more) {
        const next = relate(more.view, view).kind
        if (next === 'same' || next === 'more' || !inkCarriesOn(stable.view, more.view, view)) commitMore()
        else more = null
      }
      const expected = speed && t - speed.t <= 2 ? speed.by * (t - stable.t) : null
      const r = relate(stable.view, view, expected)
      if (r.kind === 'same') { waiting = 0; return }
      if (r.kind === 'more') {
        // while the old strokes weaken this is a fade, not a page filling in
        if (strengthIn(stable.view, view) >= STEADY) more = { t, view }
        return
      }
      if (r.kind === 'moved') { follow(t, view, r.by); return }
      // a new page counts once two samples agree on it and it has stopped getting stronger
      if (!before) return
      const since = before.t > stable.t ? relate(before.view, view, speed && speed.by * (t - before.t)) : r
      if (since.kind === 'moved') {
        // The tab scrolls on, only the step from the last good picture could not be measured.
        lost++
        const gap = speed && t - speed.t <= 2 ? Math.round(speed.by * (before.t - stable.t)) : null
        if (gap !== null && gap < view.w * 0.9 && !jumped(stable.view, before.view, gap)) follow(before.t, before.view, gap)
        else { flushScroll(); keep(before.t, before.view, 'page') }
        follow(t, view, since.by)
        return
      }
      const fading = rising(before.view, view)
      if ((since.kind !== 'same' && since.kind !== 'more') || fading) {
        unsettled++
        if (view.bands.length) { lost++; if (!fading) waiting++ }
        // tab that never holds still and cannot be followed is still better kept than dropped
        if (waiting < 4) return
      }
      flushScroll()
      if (r.all) { keep(t, view, 'page'); return }
      const at = r.bands.map(i => view.bands[i]!)
      keep(t, view, 'line', 0, { top: Math.min(...at.map(b => b.top)) / view.h, bottom: Math.max(...at.map(b => b.bottom)) / view.h })
    },
    finish() {
      if (!entries.length) return []
      commitMore()
      flushScroll()
      for (let i = 1; i < entries.length - 1;) {
        const now = entries[i]!, next = entries[i + 1]!
        if (now.kept.how === 'page' && next.kept.how === 'page' && isBlend(entries[i - 1]!.view, now.view, next.view)) entries.splice(i, 1)
        else i++
      }
      const withTab = entries.filter(e => e.view.bands.length)
      const list = withTab.length ? withTab : entries
      markRepeats(list)
      return list.map(e => e.kept)
    },
    seen: () => withStaves,
    lost: () => (samples ? lost / samples : 0),
    layout: () => {
      if (!shape) return { strings: 0, gap: null, fixed: [], rows: null }
      const { w, h, bands } = shape
      const first = bands[0]!, gap = (first.lines[first.lines.length - 1]! - first.lines[0]!) / (first.lines.length - 1)
      return {
        strings: first.lines.length,
        gap: gap / w,
        fixed: light && lit >= 6 ? oddOnes([...light].map(v => v / lit)).map(x => x / w) : [],
        // room for notation or rhythm signs above and below
        rows: { top: Math.max(0, highest - 9 * gap) / h, bottom: Math.min(h, lowest + 5 * gap) / h },
      }
    },
    restless: () => !staves && unsettled > samples / 3,
  }
}

/** Marks pages seen before, and the scrolling that follows such a page while it matches too. */
function markRepeats(list: { kept: Kept; view: View }[]) {
  /** runs of a page and the scroll frames after it, with their distance from its start */
  const runs: { e: (typeof list)[number]; at: number }[][] = []
  for (const e of list) {
    if (e.kept.how === 'scroll' && runs.length) {
      const run = runs[runs.length - 1]!
      run.push({ e, at: run[run.length - 1]!.at + e.kept.shift })
    } else runs.push([{ e, at: 0 }])
  }
  runs.forEach((run, i) => {
    const head = run[0]!.e
    if (head.kept.how !== 'page') return
    const earlier = runs.slice(0, i).filter(r => r[0]!.e.kept.how !== 'line' && r[0]!.e.kept.sameAs === null)
    let from = 0, first = earlier.find(r => twins(r[0]!.e.view, head.view))
    // a scrolling tab that starts over is seldom caught in the same place again
    if (!first && run.length > 1) for (const r of earlier) if (r.length > 1 && !first) for (const f of r) {
      const w = head.view.w, on = moved(f.e.view, head.view), back = on === null ? moved(head.view, f.e.view) : null
      if (on === null && back === null) continue
      const at = f.at + (on ?? -back!) / w
      if (!along(r, head.view, at) || !along(r, run[1]!.e.view, at + run[1]!.at)) continue
      first = r
      from = at
      break
    }
    if (!first) return
    head.kept.sameAs = first[0]!.e.kept.t
    for (const { e, at } of run.slice(1)) {
      const same = along(first, e.view, from + at)
      if (!same) return
      e.kept.sameAs = same.t
    }
  })
}

/** The frame of a run that shows the same as `view` does `at` from the run's start, or null. */
function along(run: { e: { kept: Kept; view: View }; at: number }[], view: View, at: number): Kept | null {
  // the window went on after the last kept frame
  const last = run[run.length - 1]!, end = last.at + Math.max(0, ...(last.e.kept.track ?? []).map(p => p.at))
  // a round is seldom caught at the same moments: it may start or end up to one sample's scrolling away, not more
  const steps = run.flatMap(f => [0, ...(f.e.kept.track ?? []).map(p => p.at)].map(a => f.at + a)).sort((a, b) => a - b)
  const step = steps.reduce((most, a, i) => (i ? Math.max(most, a - steps[i - 1]!) : most), 0.03)
  if (at > end + step || at < -step) return null
  const near = [...run].reverse().find(f => f.at <= at + 0.01) ?? run[0]!
  const fits = (f: typeof near) => {
    const apart = Math.round((at - f.at) * view.w), [a, b] = apart < 0 ? [view, f.e.view] : [f.e.view, view]
    if (a.bands.length !== b.bands.length) return false // the tab may have moved up or down since
    const still = standing(a, b)
    for (let s = Math.max(0, Math.abs(apart) - 6); s <= Math.abs(apart) + 6; s++) {
      // the right part on its own too: that is where a round with another ending differs
      if (alignment(a, b, s, still) > 0.7 && alignment(a, b, s, still, 0.7) > 0.75) return true
    }
    return false
  }
  // what the picture shows further right is in the frame after it
  const after = run.find(f => f.at > near.at && f.at >= at - 0.01)
  return fits(near) && (!after || fits(after)) ? near.e.kept : null
}
