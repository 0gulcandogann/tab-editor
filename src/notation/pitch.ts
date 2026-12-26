import type { Score } from '../core/model'
import { isBass, soundingPitch } from '../core/tuning'

/** 0..6 = C D E F G A B */
export type Letter = 0 | 1 | 2 | 3 | 4 | 5 | 6
export interface Spelled { letter: Letter; octave: number; alter: -1 | 0 | 1 }

export const SHARP_ORDER: Letter[] = [3, 0, 4, 1, 5, 2, 6] // F C G D A E B
export const FLAT_ORDER: Letter[] = [6, 2, 5, 1, 4, 0, 3] // B E A D G C F

const WHITE: Record<number, Letter> = { 0: 0, 2: 1, 4: 2, 5: 3, 7: 4, 9: 5, 11: 6 }

/** Guitar music is written one octave above sounding pitch. */
export function writtenPitch(score: Score, string: number, fret: number): number {
  return soundingPitch(score, string, fret) + 12
}

export function spell(midi: number, keySignature: number): Spelled {
  const pc = ((midi % 12) + 12) % 12
  const octave = Math.floor(midi / 12) - 1
  // keys with 6-7 accidentals use E#, B#, Cb, Fb for their own scale notes
  if (keySignature >= 6 && pc === 5) return { letter: 2, octave, alter: 1 }
  if (keySignature >= 7 && pc === 0) return { letter: 6, octave: octave - 1, alter: 1 }
  if (keySignature <= -6 && pc === 11) return { letter: 0, octave: octave + 1, alter: -1 }
  if (keySignature <= -7 && pc === 4) return { letter: 3, octave, alter: -1 }
  const white = WHITE[pc]
  if (white !== undefined) return { letter: white, octave, alter: 0 }
  if (keySignature >= 0) return { letter: WHITE[pc - 1]!, octave, alter: 1 }
  // flats: the upper letter; black keys never sit on B/C boundary, so octave is unchanged
  return { letter: WHITE[pc + 1]!, octave, alter: -1 }
}

export function keyAlter(letter: Letter, keySignature: number): -1 | 0 | 1 {
  if (keySignature > 0) return SHARP_ORDER.slice(0, keySignature).includes(letter) ? 1 : 0
  if (keySignature < 0) return FLAT_ORDER.slice(0, -keySignature).includes(letter) ? -1 : 0
  return 0
}

/** Added to a staff step: the bass clef reads twelve steps lower than the treble clef. */
export const clefShift = (score: Score) => (isBass(score.tuning) ? 12 : 0)

/** Diatonic steps above the bottom treble line (E4 = 0). */
export function staffStep(p: Spelled): number {
  return p.octave * 7 + p.letter - (4 * 7 + 2)
}

