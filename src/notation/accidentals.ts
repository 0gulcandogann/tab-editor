import { keyAlter, staffStep, type Spelled } from './pitch'

export type Accidental = 'sharp' | 'flat' | 'natural' | null

/**
 * For each beat, for each note (same order as given): the accidental sign to draw.
 * An alteration carries to the end of the measure on the same staff step (same letter and octave).
 */
export function measureAccidentals(notes: Spelled[][], keySignature: number): Accidental[][] {
  const current = new Map<number, -1 | 0 | 1>()
  return notes.map(beat =>
    beat.map(p => {
      const step = staffStep(p)
      const now = current.has(step) ? current.get(step)! : keyAlter(p.letter, keySignature)
      current.set(step, p.alter)
      if (p.alter === now) return null
      return p.alter === 1 ? 'sharp' : p.alter === -1 ? 'flat' : 'natural'
    }),
  )
}
