import { measureFill } from '../core/duration'
import type { Score, TimeSig } from '../core/model'
import { effectiveTimeSig, readingOrder } from '../core/order'

export interface BeatBox { ref: number; beat: number; x: number }
export interface MeasureBox { ref: number; x: number; width: number; showTimeSig: boolean; fill: 'under' | 'full' | 'over' }
export interface System { y: number; measures: MeasureBox[]; beats: BeatBox[]; first: boolean }
export interface TabLayout { width: number; height: number; systems: System[] }

export const TAB = { stringGap: 15, beatWidth: 30, measurePad: 14, systemGap: 40, clefWidth: 60, topPad: 30 }
export const TIME_SIG_WIDTH = 28
/** Space under the lowest string for duration stems. */
export const STEM_AREA = 40

export function systemHeight(strings: number): number {
  return TAB.topPad + (strings - 1) * TAB.stringGap + STEM_AREA
}

const sameSig = (a: TimeSig, b: TimeSig) => a.num === b.num && a.den === b.den

export function layoutTab(score: Score, width: number): TabLayout {
  const refs = readingOrder(score)
  const sysH = systemHeight(score.tuning.length)
  const systems: System[] = []
  let sys: System | null = null
  let x = 0

  refs.forEach((r, i) => {
    const measure = score.measures.find(m => m.id === r.measureId)!
    const beats = measure.voices[0]?.beats ?? []
    const ts = effectiveTimeSig(score, i)
    const showTimeSig = i === 0 || !sameSig(ts, effectiveTimeSig(score, i - 1))
    const w = 2 * TAB.measurePad + beats.length * TAB.beatWidth + (showTimeSig ? TIME_SIG_WIDTH : 0)

    if (!sys || (sys.measures.length > 0 && x + w > width)) {
      sys = { y: systems.length * (sysH + TAB.systemGap), measures: [], beats: [], first: systems.length === 0 }
      systems.push(sys)
      x = TAB.clefWidth
    }
    sys.measures.push({ ref: i, x, width: w, showTimeSig, fill: measureFill(measure, ts) })
    const beatStart = x + TAB.measurePad + (showTimeSig ? TIME_SIG_WIDTH : 0)
    beats.forEach((_, b) => sys!.beats.push({ ref: i, beat: b, x: beatStart + b * TAB.beatWidth + TAB.beatWidth / 2 }))
    x += w
  })

  return { width, height: systems.length * (sysH + TAB.systemGap), systems }
}
