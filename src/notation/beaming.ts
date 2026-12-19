import { durationTicks, measureCapacity, TICKS_PER_QUARTER } from '../core/duration'
import type { Beat, TimeSig } from '../core/model'

const EIGHTH = TICKS_PER_QUARTER / 2

/** Window lengths (ticks) that beams may not cross; they sum to the measure capacity. */
export function beamWindows(ts: TimeSig): number[] {
  const cap = measureCapacity(ts)
  if (ts.den === 8) {
    if (ts.num % 3 === 0) return Array.from({ length: ts.num / 3 }, () => 3 * EIGHTH)
    const parts: number[] = []
    let left = ts.num
    while (left > 3) { parts.push(2); left -= 2 }
    parts.push(left)
    return parts.map(p => p * EIGHTH)
  }
  // quarter windows (den 2, 4, 16 and anything else), with a remainder window at the end
  const out: number[] = []
  let left = cap
  while (left >= TICKS_PER_QUARTER) { out.push(TICKS_PER_QUARTER); left -= TICKS_PER_QUARTER }
  if (left > 0) out.push(left)
  return out
}

/** Groups (≥ 2 beats) of beat indices to beam together. Lone beamable beats are left out (they get flags). */
export function beamGroups(beats: Beat[], ts: TimeSig): number[][] {
  const bounds: number[] = []
  let acc = 0
  for (const w of beamWindows(ts)) { acc += w; bounds.push(acc) }
  const windowOf = (start: number) => {
    const i = bounds.findIndex(b => start < b - 1e-6)
    return i === -1 ? bounds.length : i // past capacity → one trailing window
  }

  const groups: number[][] = []
  let cur: number[] = []
  let curWindow = -1
  const flush = () => { if (cur.length >= 2) groups.push(cur); cur = [] }

  let t = 0
  beats.forEach((beat, i) => {
    const w = windowOf(t)
    const beamable = !beat.rest && beat.duration.value >= 8
    if (!beamable || w !== curWindow) flush()
    if (beamable) { cur.push(i); curWindow = w }
    else curWindow = -1
    t += durationTicks(beat.duration)
  })
  flush()
  return groups
}
