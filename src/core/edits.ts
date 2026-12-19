import { emptyMeasure, restBeat, type Beat, type Duration, type Measure, type Note, type Score } from './model'

export type NoteFlag = 'hammerPull' | 'vibrato' | 'dead' | 'tieFromPrev' | 'letRing'

export type Edit =
  | { type: 'setNote'; measureId: string; beat: number; string: number; fret: number }
  | { type: 'clearNote'; measureId: string; beat: number; string: number }
  | { type: 'insertBeat'; measureId: string; at: number; duration: Duration }
  | { type: 'deleteBeat'; measureId: string; beat: number }
  | { type: 'setDuration'; measureId: string; beat: number; duration: Duration }
  | { type: 'toggleNoteFlag'; measureId: string; beat: number; string: number; flag: NoteFlag }
  | { type: 'toggleSlide'; measureId: string; beat: number; string: number }
  | { type: 'toggleBend'; measureId: string; beat: number; string: number }
  | { type: 'togglePalmMute'; measureId: string; beat: number }
  | { type: 'addMeasure'; sectionId: string; at: number; /** id for the new measure (random if omitted) */ measureId?: string }
  | { type: 'setTuning'; tuning: number[] }
  | { type: 'setKeySignature'; keySignature: number }

export const MAX_FRET = 24

function measureOf(score: Score, id: string): Measure {
  const m = score.measures.find(x => x.id === id)
  if (!m) throw new Error(`unknown measure ${id}`)
  return m
}

function beatsOf(score: Score, measureId: string): Beat[] {
  const voice = measureOf(score, measureId).voices[0]
  if (!voice) throw new Error(`measure ${measureId} has no voice`)
  return voice.beats
}

function beatOf(score: Score, measureId: string, index: number): Beat {
  const b = beatsOf(score, measureId)[index]
  if (!b) throw new RangeError(`no beat ${index} in measure ${measureId}`)
  return b
}

function noteOf(score: Score, measureId: string, index: number, string: number): Note | undefined {
  return beatOf(score, measureId, index).notes.find(n => n.string === string)
}

/** Applies one named edit and returns a new score. The input is never mutated. */
export function applyEdit(score: Score, edit: Edit): Score {
  const s = structuredClone(score)
  switch (edit.type) {
    case 'setNote': {
      if (!Number.isInteger(edit.fret) || edit.fret < 0 || edit.fret > MAX_FRET) throw new RangeError(`fret ${edit.fret} out of range`)
      if (!Number.isInteger(edit.string) || edit.string < 0 || edit.string >= s.tuning.length) throw new RangeError(`string ${edit.string} out of range`)
      const b = beatOf(s, edit.measureId, edit.beat)
      b.notes = b.notes.filter(n => n.string !== edit.string)
      b.notes.push({ string: edit.string, fret: edit.fret })
      b.notes.sort((x, y) => x.string - y.string)
      b.rest = false
      break
    }
    case 'clearNote': {
      const b = beatOf(s, edit.measureId, edit.beat)
      b.notes = b.notes.filter(n => n.string !== edit.string)
      if (b.notes.length === 0) b.rest = true
      break
    }
    case 'insertBeat': {
      const beats = beatsOf(s, edit.measureId)
      const at = Math.max(0, Math.min(edit.at, beats.length))
      beats.splice(at, 0, restBeat(edit.duration))
      break
    }
    case 'deleteBeat': {
      const beats = beatsOf(s, edit.measureId)
      beatOf(s, edit.measureId, edit.beat)
      beats.splice(edit.beat, 1)
      if (beats.length === 0) beats.push(restBeat())
      break
    }
    case 'setDuration':
      beatOf(s, edit.measureId, edit.beat).duration = { ...edit.duration }
      break
    case 'toggleNoteFlag': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (n[edit.flag]) delete n[edit.flag]
      else n[edit.flag] = true
      break
    }
    case 'toggleSlide': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (n.slide) delete n.slide
      else n.slide = 'to-next'
      break
    }
    case 'toggleBend': {
      const n = noteOf(s, edit.measureId, edit.beat, edit.string)
      if (!n) break
      if (n.bend) delete n.bend
      else n.bend = { semitones: 2 }
      break
    }
    case 'togglePalmMute': {
      const b = beatOf(s, edit.measureId, edit.beat)
      if (b.palmMute) delete b.palmMute
      else b.palmMute = true
      break
    }
    case 'addMeasure': {
      const section = s.sections.find(x => x.id === edit.sectionId)
      if (!section) throw new Error(`unknown section ${edit.sectionId}`)
      if (edit.measureId && s.measures.some(x => x.id === edit.measureId)) throw new Error(`measure ${edit.measureId} exists`)
      const m = emptyMeasure(edit.measureId)
      s.measures.push(m)
      const at = Math.max(0, Math.min(edit.at, section.measureIds.length))
      section.measureIds.splice(at, 0, m.id)
      break
    }
    case 'setTuning':
      if (edit.tuning.length === 0) throw new RangeError('empty tuning')
      s.tuning = [...edit.tuning]
      break
    case 'setKeySignature':
      if (!Number.isInteger(edit.keySignature) || edit.keySignature < -7 || edit.keySignature > 7) throw new RangeError(`key signature ${edit.keySignature} out of range`)
      s.keySignature = edit.keySignature
      break
  }
  return s
}
