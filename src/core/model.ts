import { TUNINGS } from './tuning'

export type DurationValue = 1 | 2 | 4 | 8 | 16 | 32 | 64

export interface Duration {
  value: DurationValue
  dots: 0 | 1 | 2
  tuplet?: { n: number; of: number }
}

export interface TimeSig {
  num: number
  den: number
}

export interface Note {
  /** 0 = highest string */
  string: number
  /** relative to the capo */
  fret: number
  tieFromPrev?: boolean
  /** an arc to the next note on this string (H or P by the fret change) */
  hammerPull?: boolean
  /** slides into this note from below */
  slideIn?: boolean
  /** slides out downwards, or on to the next note on this string */
  slide?: 'out' | 'to-next'
  /** semitones: 0.5 = ¼, 1 = ½, 2 = full, 3 = 1½, 4 = 2 */
  bend?: { semitones: number; release?: boolean; pre?: boolean }
  vibrato?: boolean
  dead?: boolean
  ghost?: boolean
  letRing?: boolean
  harmonic?: boolean
}

export interface Beat {
  id: string
  duration: Duration
  rest: boolean
  notes: Note[]
  palmMute?: boolean
}

export interface Voice {
  beats: Beat[]
}

export interface Measure {
  id: string
  /** only set where the time signature changes */
  timeSignature?: TimeSig
  /** v1 edits and renders voices[0] only */
  voices: Voice[]
}

/** A reusable part of the song, e.g. "Riff 1". */
export interface Section {
  id: string
  name: string
  measureIds: string[]
}

/** One appearance of a section in the song. */
export interface Placement {
  id: string
  sectionId: string
  repeat: number
}

export interface Score {
  formatVersion: 1
  meta: { title: string; artist: string }
  /** MIDI note numbers, high → low */
  tuning: number[]
  capo: number
  /** -7..7, sharps > 0 */
  keySignature: number
  sections: Section[]
  measures: Measure[]
  songOrder: Placement[]
}

export function newId(): string {
  return crypto.randomUUID()
}

export function restBeat(duration: Duration = { value: 4, dots: 0 }): Beat {
  return { id: newId(), duration: { ...duration }, rest: true, notes: [] }
}

export function emptyMeasure(id: string = newId()): Measure {
  return { id, voices: [{ beats: [{ ...restBeat(), id: `${id}.0` }] }] }
}

export function createScore(opts: { tuning?: number[] } = {}): Score {
  const measure: Measure = { ...emptyMeasure(), timeSignature: { num: 4, den: 4 } }
  const section: Section = { id: newId(), name: 'Riff 1', measureIds: [measure.id] }
  return {
    formatVersion: 1,
    meta: { title: '', artist: '' },
    tuning: [...(opts.tuning ?? TUNINGS['Standard E']!)],
    capo: 0,
    keySignature: 0,
    sections: [section],
    measures: [measure],
    songOrder: [{ id: newId(), sectionId: section.id, repeat: 1 }],
  }
}
