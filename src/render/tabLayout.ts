import { measureFill } from '../core/duration'
import type { Beat, DurationValue, Score, TimeSig } from '../core/model'
import { meters, readingOrder } from '../core/order'
import { barShape, type BarShape } from '../notation/barShape'
import { NOTATION } from '../notation/geometry'
import { besideWidth, halfBox, ROWS } from './techniques'

export interface BeatBox { ref: number; beat: number; x: number; width: number }
export interface MeasureBox {
  ref: number; x: number; width: number; showTimeSig: boolean; fill: 'under' | 'full' | 'over'
  /** first / last measure of its placement, and that placement's repeat count */
  placementStart: boolean; placementEnd: boolean; repeat: number
  shape: BarShape
  /** where a click adds a beat to an open bar, or a bar after the last one (only in the editor) */
  slot?: { x: number; bar: boolean }
}
export interface System {
  y: number; height: number; measures: MeasureBox[]; beats: BeatBox[]; first: boolean
  /** room over the notation, between it and the marks of the tab, and for those marks: as much as this line needs */
  above: number; below: number; band: number
}
export interface TabLayout { width: number; height: number; systems: System[] }

/** The most room the marks above the top string take: bend arrows with their labels. */
export const TECH_BAND = 80
export const TAB = { stringGap: 15, beatWidth: 30, measurePad: 14, systemGap: 24, clefWidth: 60 }
/** Longer notes stand wider, though not in proportion: a half note is not eight times a sixteenth. */
const ROOM: Record<DurationValue, number> = { 1: 66, 2: 50, 4: 38, 8: TAB.beatWidth, 16: 26, 32: 24, 64: 24 }
/** A line is stretched to the right edge, but not so far that it falls apart. */
const MAX_STRETCH = 1.9
/** Room that is always there, so that ordinary notes move nothing while they are typed. */
const LEAST = { above: 46, below: 48, band: 26 }

/** A beat is wider when a mark needs room: a bend arrow, a slide line or a hammer-on arc. */
export function beatWidth(beat: Beat): number {
  let w = ROOM[beat.duration.value] * (beat.duration.dots ? 1.15 : 1)
  for (const n of beat.notes) {
    // a bend followed by a vibrato needs room for the wave after the arrow
    if (n.bend && n.vibrato) w = Math.max(w, 72)
    if (n.bend && (n.bend.release || n.bend.pre)) w = Math.max(w, 52)
    if (n.bend || n.slide === 'to-next' || n.hammerPull) w = Math.max(w, 44)
    // a wide number box such as (12) or ‹12›
    const box = halfBox(n) * 2
    if (box > 26) w = Math.max(w, box + 10)
    w = Math.max(w, besideWidth(n))
  }
  return w
}
export const TIME_SIG_WIDTH = 28
/** Room for the + at the end of an open bar. */
export const SLOT = 24
/** Extra width on each side of a repeated placement for the repeat sign. */
export const REPEAT_PAD = 10
/** Space under the lowest string for duration stems. */
export const STEM_AREA = 50

const STAFF = 4 * NOTATION.lineGap

/** y of the top notation staff line. */
export function staffTop(sys: System): number {
  return sys.y + sys.above
}

/** y of the highest tab string. */
export function tabTop(sys: System): number {
  return sys.y + sys.above + STAFF + sys.below + sys.band
}

/** How high above the top string the marks of these beats reach. */
function bandOf(beats: Beat[]): number {
  const notes = beats.flatMap(b => b.notes), any = (f: (n: Beat['notes'][number]) => unknown) => notes.some(f)
  if (any(n => n.bend) || beats.some(b => b.whammy)) return TECH_BAND
  if (any(n => n.letRing)) return ROWS.letRing + 10
  if (beats.some(b => b.palmMute)) return ROWS.palmMute + 10
  if (any(n => n.vibrato || n.trill)) return ROWS.vibrato + 11
  if (any(n => n.hammerPull && n.string === 0)) return 32
  return LEAST.band
}

/** Where the key signature starts, right behind the clef. */
export const KEY_X = 38
/** Width the key signature needs beyond the clef's own room. */
export function keySigWidth(k: number): number {
  return k === 0 ? 0 : Math.max(0, KEY_X + Math.abs(k) * 8 + 8 - TAB.clefWidth)
}

const sameSig = (a: TimeSig, b: TimeSig) => a.num === b.num && a.den === b.den

export function layoutTab(score: Score, width: number, opts: { slots?: boolean } = {}): TabLayout {
  const refs = readingOrder(score), sigs = meters(score), byId = new Map(score.measures.map(m => [m.id, m])), shapes = new Map<string, BarShape>()
  const startX = TAB.clefWidth + keySigWidth(score.keySignature)

  interface Bar { box: MeasureBox; beats: Beat[]; widths: number[]; before: number; after: number }
  const lines: Bar[][] = []
  let x = Infinity
  refs.forEach((r, i) => {
    const measure = byId.get(r.measureId)!, beats = measure.voices[0]?.beats ?? [], ts = sigs[i]!
    const showTimeSig = i === 0 || !sameSig(ts, sigs[i - 1]!)
    const placementStart = i === 0 || refs[i - 1]!.placementId !== r.placementId
    const placementEnd = i === refs.length - 1 || refs[i + 1]!.placementId !== r.placementId
    const repeat = score.songOrder.find(p => p.id === r.placementId)?.repeat ?? 1
    const widths = beats.map(beatWidth), fill = measureFill(measure, ts), open = !!opts.slots && fill === 'under'
    const before = (repeat > 1 && placementStart ? REPEAT_PAD : 0) + TAB.measurePad + (showTimeSig ? TIME_SIG_WIDTH : 0)
    const after = (repeat > 1 && placementEnd ? REPEAT_PAD : 0) + TAB.measurePad + (open ? SLOT : 0)
    const w = before + widths.reduce((a, b) => a + b, 0) + after
    // a linked bar plays in one meter wherever it is, so its shape is worked out once
    const key = `${r.measureId} ${ts.num}/${ts.den}`, shape = shapes.get(key) ?? barShape(score, beats, ts)
    shapes.set(key, shape)
    if (!lines.length || x + w > width) { lines.push([]); x = startX }
    lines[lines.length - 1]!.push({ box: { ref: i, x: 0, width: w, showTimeSig, fill, placementStart, placementEnd, repeat, shape, ...(open ? { slot: { x: 0, bar: false } } : {}) }, beats, widths, before, after })
    x += w
  })

  const systems: System[] = []
  const tab = (score.tuning.length - 1) * TAB.stringGap + STEM_AREA
  let y = 0
  lines.forEach((bars, n) => {
    const notes = bars.reduce((t, b) => t + b.widths.reduce((a, w) => a + w, 0), 0), used = bars.reduce((t, b) => t + b.box.width, startX)
    // every line but the last reaches the right edge; the last one stays as it is typed
    const stretch = n < lines.length - 1 && notes ? Math.min(MAX_STRETCH, Math.max(1, 1 + (width - 2 - used) / notes)) : 1
    const boxes: BeatBox[] = []
    let at = startX
    for (const { box, widths, before, after } of bars) {
      box.x = at
      let bx = at + before
      widths.forEach((w, b) => { const bw = w * stretch; boxes.push({ ref: box.ref, beat: b, x: bx + bw / 2, width: bw }); bx += bw })
      if (box.slot) box.slot.x = bx + SLOT / 2
      at = bx + after
      box.width = at - box.x
      if (!box.slot && opts.slots && box.ref === refs.length - 1) box.slot = { x: Math.min(at + 18, width - 10), bar: true }
    }
    const ink = bars.flatMap(b => b.box.shape.beats.filter(s => s.geom)), top = Math.min(0, ...ink.map(s => s.top!)), bottom = Math.max(0, ...ink.map(s => s.bottom!))
    const named = bars.some(b => b.box.placementStart), above = Math.max(LEAST.above + (named ? 8 : 0), Math.ceil(-top) + (named ? 24 : 10)), below = Math.max(LEAST.below, Math.ceil(bottom - STAFF) + 12)
    const band = bandOf(bars.flatMap(b => b.beats)), height = above + STAFF + below + band + tab
    systems.push({ y, height, above, below, band, measures: bars.map(b => b.box), beats: boxes, first: n === 0 })
    y += height + TAB.systemGap
  })
  return { width, height: y, systems }
}
