import { measureFill } from '../core/duration'
import type { Score, TimeSig } from '../core/model'
import { effectiveTimeSig, readingOrder } from '../core/order'
import { NOTATION, NOTATION_BLOCK } from '../notation/geometry'

export interface BeatBox { ref: number; beat: number; x: number }
export interface MeasureBox {
  ref: number; x: number; width: number; showTimeSig: boolean; fill: 'under' | 'full' | 'over'
  /** first / last measure of its placement, and that placement's repeat count */
  placementStart: boolean; placementEnd: boolean; repeat: number
}
export interface System { y: number; measures: MeasureBox[]; beats: BeatBox[]; first: boolean }
export interface TabLayout { width: number; height: number; systems: System[] }

export const TAB = { stringGap: 15, beatWidth: 30, measurePad: 14, systemGap: 40, clefWidth: 60, topPad: 30 }
export const TIME_SIG_WIDTH = 28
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

export function layoutTab(score: Score, width: number): TabLayout {
  const refs = readingOrder(score)
  const sysH = systemHeight(score.tuning.length)
  const systems: System[] = []
  let sys: System | null = null
  let x = 0
  const startX = TAB.clefWidth + keySigWidth(score.keySignature)

  refs.forEach((r, i) => {
    const measure = score.measures.find(m => m.id === r.measureId)!
    const beats = measure.voices[0]?.beats ?? []
    const ts = effectiveTimeSig(score, i)
    const showTimeSig = i === 0 || !sameSig(ts, effectiveTimeSig(score, i - 1))
    const placementStart = i === 0 || refs[i - 1]!.placementId !== r.placementId
    const placementEnd = i === refs.length - 1 || refs[i + 1]!.placementId !== r.placementId
    const repeat = score.songOrder.find(p => p.id === r.placementId)?.repeat ?? 1
    const padL = repeat > 1 && placementStart ? REPEAT_PAD : 0
    const padR = repeat > 1 && placementEnd ? REPEAT_PAD : 0
    const w = 2 * TAB.measurePad + beats.length * TAB.beatWidth + (showTimeSig ? TIME_SIG_WIDTH : 0) + padL + padR

    if (!sys || (sys.measures.length > 0 && x + w > width)) {
      sys = { y: systems.length * (sysH + TAB.systemGap), measures: [], beats: [], first: systems.length === 0 }
      systems.push(sys)
      x = startX
    }
    sys.measures.push({ ref: i, x, width: w, showTimeSig, fill: measureFill(measure, ts), placementStart, placementEnd, repeat })
    const beatStart = x + padL + TAB.measurePad + (showTimeSig ? TIME_SIG_WIDTH : 0)
    beats.forEach((_, b) => sys!.beats.push({ ref: i, beat: b, x: beatStart + b * TAB.beatWidth + TAB.beatWidth / 2 }))
    x += w
  })

  return { width, height: systems.length * (sysH + TAB.systemGap), systems }
}
