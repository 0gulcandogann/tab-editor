import type { Score } from './model'

/** Preset tunings as MIDI note numbers, high → low. */
export const TUNINGS: Record<string, number[]> = {
  'Standard E': [64, 59, 55, 50, 45, 40],
  'Drop D': [64, 59, 55, 50, 45, 38],
  'D Standard': [62, 57, 53, 48, 43, 38],
  'Drop C': [62, 57, 53, 48, 43, 36],
  'C Standard': [60, 55, 51, 46, 41, 36],
}

export function soundingPitch(score: Score, string: number, fret: number): number {
  const open = score.tuning[string]
  if (open === undefined) throw new RangeError(`no string ${string}`)
  return open + score.capo + fret
}
