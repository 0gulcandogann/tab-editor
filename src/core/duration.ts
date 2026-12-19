import type { Duration, Measure, TimeSig } from './model'

export const TICKS_PER_QUARTER = 960
const WHOLE = TICKS_PER_QUARTER * 4

export function durationTicks(d: Duration): number {
  let t = WHOLE / d.value
  if (d.dots === 1) t *= 1.5
  else if (d.dots === 2) t *= 1.75
  if (d.tuplet) t = (t * d.tuplet.of) / d.tuplet.n
  return t
}

export function measureCapacity(ts: TimeSig): number {
  return ts.num * (WHOLE / ts.den)
}

export function measureFill(m: Measure, ts: TimeSig): 'under' | 'full' | 'over' {
  const used = (m.voices[0]?.beats ?? []).reduce((sum, b) => sum + durationTicks(b.duration), 0)
  const cap = measureCapacity(ts)
  // tolerate float noise from tuplets
  if (Math.abs(used - cap) < 1e-6) return 'full'
  return used < cap ? 'under' : 'over'
}
