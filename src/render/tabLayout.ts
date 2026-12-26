import { measureFill } from '../core/duration'
import type { Beat, Score, TimeSig } from '../core/model'
import { meters, readingOrder } from '../core/order'
import { NOTATION, NOTATION_BLOCK } from '../notation/geometry'
import { besideWidth, halfBox } from './techniques'

export interface BeatBox { ref: number; beat: number; x: number; width: number }
export interface MeasureBox {
  ref: number; x: number; width: number; showTimeSig: boolean; fill: 'under' | 'full' | 'over'
  /** first / last measure of its placement, and that placement's repeat count */
  placementStart: boolean; placementEnd: boolean; repeat: number
  /** where a click adds a beat to an open bar, or a bar after the last one (only in the editor) */
  slot?: { x: number; bar: boolean }
}
export interface System { y: number; measures: MeasureBox[]; beats: BeatBox[]; first: boolean }
export interface TabLayout { width: number; height: number; systems: System[] }

/** The band above the top string for bend arrows, their labels and the P.M. / let ring / vibrato lines. */
export const TECH_BAND = 80
export const TAB = { stringGap: 15, beatWidth: 30, measurePad: 14, systemGap: 40, clefWidth: 60, topPad: TECH_BAND }

/** A beat is wider when a mark needs room: a bend arrow, a slide line or a hammer-on arc. */
export function beatWidth(beat: Beat): number {
  let w = TAB.beatWidth
  for (const n of beat.notes) {
    // a bend followed by a vibrato needs room for the wave after the arrow
    if (n.bend && n.vibrato) w = Math.max(w, 72)
    if (n.bend && (n.bend.release || n.bend.pre)) w = Math.max(w, 52)
    if (n.bend || n.slide === 'to-next' || n.hammerPull) w = Math.max(w, 44)
    // a wide number box such as (12) or ‹12›
    const box = halfBox(n) * 2
    if (box > 24) w = Math.max(w, box + 10)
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
export const STEM_AREA = 40

/** A system is the notation block on top of the tab staff. */
export function systemHeight(strings: number): number {
  return NOTATION_BLOCK + TAB.topPad + (strings - 1) * TAB.stringGap + STEM_AREA
}

/** y of the top notation staff line. */
export function staffTop(sys: System): number {
  return sys.y + NOTATION.above
}

/** y of the highest tab string. */
export function tabTop(sys: System): number {
  return sys.y + NOTATION_BLOCK + TAB.topPad
}

/** Width the key signature takes after the clef. */
export function keySigWidth(k: number): number {
  return k === 0 ? 0 : Math.abs(k) * 8 + 6
}

const sameSig = (a: TimeSig, b: TimeSig) => a.num === b.num && a.den === b.den

export function layoutTab(score: Score, width: number, opts: { slots?: boolean } = {}): TabLayout {
  const refs = readingOrder(score), sigs = meters(score), byId = new Map(score.measures.map(m => [m.id, m]))
  const sysH = systemHeight(score.tuning.length)
  const systems: System[] = []
  let sys: System | null = null
  let x = 0
  const startX = TAB.clefWidth + keySigWidth(score.keySignature)

  refs.forEach((r, i) => {
    const measure = byId.get(r.measureId)!
    const beats = measure.voices[0]?.beats ?? []
    const ts = sigs[i]!
    const showTimeSig = i === 0 || !sameSig(ts, sigs[i - 1]!)
    const placementStart = i === 0 || refs[i - 1]!.placementId !== r.placementId
    const placementEnd = i === refs.length - 1 || refs[i + 1]!.placementId !== r.placementId
    const repeat = score.songOrder.find(p => p.id === r.placementId)?.repeat ?? 1
    const padL = repeat > 1 && placementStart ? REPEAT_PAD : 0
    const padR = repeat > 1 && placementEnd ? REPEAT_PAD : 0
    const widths = beats.map(beatWidth)
    const fill = measureFill(measure, ts), open = !!opts.slots && fill === 'under'
    const w = 2 * TAB.measurePad + widths.reduce((a, b) => a + b, 0) + (showTimeSig ? TIME_SIG_WIDTH : 0) + padL + padR + (open ? SLOT : 0)

    if (!sys || (sys.measures.length > 0 && x + w > width)) {
      sys = { y: systems.length * (sysH + TAB.systemGap), measures: [], beats: [], first: systems.length === 0 }
      systems.push(sys)
      x = startX
    }
    const box: MeasureBox = { ref: i, x, width: w, showTimeSig, fill, placementStart, placementEnd, repeat }
    sys.measures.push(box)
    const beatStart = x + padL + TAB.measurePad + (showTimeSig ? TIME_SIG_WIDTH : 0)
    let bx = beatStart
    widths.forEach((bw, b) => {
      sys!.beats.push({ ref: i, beat: b, x: bx + bw / 2, width: bw })
      bx += bw
    })
    x += w
    if (open) box.slot = { x: bx + SLOT / 2, bar: false }
    else if (opts.slots && i === refs.length - 1) box.slot = { x: Math.min(x + 18, width - 10), bar: true }
  })

  return { width, height: systems.length * (sysH + TAB.systemGap), systems }
}
