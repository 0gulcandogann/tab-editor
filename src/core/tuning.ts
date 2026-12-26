import type { Score } from './model'

/** Preset tunings as MIDI note numbers, high → low, by kind of instrument. */
export const TUNING_GROUPS: { name: string; tunings: Record<string, number[]> }[] = [
  { name: 'Guitar', tunings: {
    'Standard E': [64, 59, 55, 50, 45, 40],
    'Eb Standard': [63, 58, 54, 49, 44, 39],
    'D Standard': [62, 57, 53, 48, 43, 38],
    'C Standard': [60, 55, 51, 46, 41, 36],
    'Drop D': [64, 59, 55, 50, 45, 38],
    'Drop C#': [63, 58, 54, 49, 44, 37],
    'Drop C': [62, 57, 53, 48, 43, 36],
    'Drop B': [61, 56, 52, 47, 42, 35],
    'DADGAD': [62, 57, 55, 50, 45, 38],
    'Open G': [62, 59, 55, 50, 43, 38],
  } },
  { name: '7 strings', tunings: {
    '7 strings, standard': [64, 59, 55, 50, 45, 40, 35],
    '7 strings, drop A': [64, 59, 55, 50, 45, 40, 33],
  } },
  { name: '8 strings', tunings: {
    '8 strings, standard': [64, 59, 55, 50, 45, 40, 35, 30],
    '8 strings, drop E': [64, 59, 55, 50, 45, 40, 35, 28],
  } },
  { name: 'Bass', tunings: {
    'Bass': [43, 38, 33, 28],
    'Bass, drop D': [43, 38, 33, 26],
    'Bass, 5 strings': [43, 38, 33, 28, 23],
    'Bass, 6 strings': [48, 43, 38, 33, 28, 23],
  } },
]
export const TUNINGS: Record<string, number[]> = Object.assign({}, ...TUNING_GROUPS.map(g => g.tunings))

const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
/** The name of a note without its octave. */
export const pitchName = (midi: number) => NAMES[((midi % 12) + 12) % 12]!

/** Written in the bass clef: the highest string is no higher than the D string of a guitar. */
export const isBass = (tuning: number[]) => (tuning[0] ?? 64) <= 50

export function soundingPitch(score: Score, string: number, fret: number): number {
  const open = score.tuning[string]
  if (open === undefined) throw new RangeError(`no string ${string}`)
  return open + score.capo + fret
}
