import { applyEdit, MAX_FRET, type Edit, type NoteFlag } from '../core/edits'
import { measureFill } from '../core/duration'
import { newId, type Beat, type Duration, type DurationValue, type Score } from '../core/model'
import { effectiveTimeSig, readingOrder } from '../core/order'
import { initialCursor, type Cursor } from './cursor'

export { initialCursor, type Cursor }

export const TWO_DIGIT_MS = 600

export interface PendingDigit {
  at: { ref: number; beat: number; string: number }
  digit: number
  time: number
}

export interface KeyInput {
  key: string
  ctrl: boolean
  shift: boolean
  alt: boolean
  /** ms */
  time: number
}

export interface KeyResult {
  edits: Edit[]
  cursor: Cursor
  pending: PendingDigit | null
  handled: boolean
  /** true when these edits continue the previous key's edit (second digit of a two-digit fret) */
  mergeWithPrevious: boolean
}

const FLAG_KEYS: Record<string, NoteFlag> = { h: 'hammerPull', v: 'vibrato', x: 'dead', l: 'tieFromPrev' }

function beatsAt(score: Score, ref: number): Beat[] {
  const r = readingOrder(score)[ref]
  const m = r && score.measures.find(x => x.id === r.measureId)
  return m?.voices[0]?.beats ?? []
}

function clampCursor(score: Score, c: Cursor): Cursor {
  const refs = readingOrder(score)
  const ref = Math.max(0, Math.min(c.ref, refs.length - 1))
  const beat = Math.max(0, Math.min(c.beat, beatsAt(score, ref).length - 1))
  const string = Math.max(0, Math.min(c.string, score.tuning.length - 1))
  return { ...c, ref, beat, string }
}

export function handleKey(score: Score, cursorIn: Cursor, pending: PendingDigit | null, k: KeyInput): KeyResult {
  const cursor = clampCursor(score, cursorIn)
  const refs = readingOrder(score)
  const ref = refs[cursor.ref]
  const unhandled: KeyResult = { edits: [], cursor: cursorIn, pending, handled: false, mergeWithPrevious: false }
  if (!ref) return unhandled
  const measureId = ref.measureId
  const beats = beatsAt(score, cursor.ref)
  const beat = beats[cursor.beat]!
  const at = { measureId, beat: cursor.beat }
  const done = (edits: Edit[], c: Cursor = cursor, p: PendingDigit | null = null, merge = false): KeyResult => ({ edits, cursor: c, pending: p, handled: true, mergeWithPrevious: merge })
  const setDur = (d: Duration) => done([{ type: 'setDuration', ...at, duration: d }], { ...cursor, duration: d })

  if (k.alt) return unhandled
  if (k.ctrl) {
    if (k.key === 'ArrowRight') return done([], { ...cursor, ref: Math.min(cursor.ref + 1, refs.length - 1), beat: 0 })
    if (k.key === 'ArrowLeft') return done([], { ...cursor, ref: Math.max(cursor.ref - 1, 0), beat: 0 })
    const section = score.sections.find(s => s.id === ref.sectionId)!
    const idx = section.measureIds.indexOf(measureId)
    // after an edit, find a measure of this section inside the cursor's own placement
    const inPlacement = (s: Score, mid: string) => readingOrder(s).findIndex(r => r.placementId === ref.placementId && r.measureId === mid)
    if (k.key === 'Enter') {
      const newMeasureId = newId()
      const edit: Edit = { type: 'addMeasure', sectionId: section.id, at: idx + 1, measureId: newMeasureId }
      return done([edit], { ...cursor, ref: inPlacement(applyEdit(score, edit), newMeasureId), beat: 0 })
    }
    if (k.key === 'Backspace') {
      if (section.measureIds.length < 2) return unhandled
      const edit: Edit = { type: 'deleteMeasure', measureId }
      const after = applyEdit(score, edit)
      if (idx > 0) {
        const prevId = section.measureIds[idx - 1]!
        return done([edit], { ...cursor, ref: inPlacement(after, prevId), beat: beatsAt(after, inPlacement(after, prevId)).length - 1 })
      }
      // first measure of the placement: go to the end of the measure before the placement, if any
      const prev = inPlacement(after, section.measureIds[1]!) - 1
      if (prev < 0) return done([edit], { ...cursor, ref: 0, beat: 0 })
      return done([edit], { ...cursor, ref: prev, beat: beatsAt(after, prev).length - 1 })
    }
    return unhandled
  }

  if (/^[0-9]$/.test(k.key)) {
    const d = Number(k.key)
    const spot = { ref: cursor.ref, beat: cursor.beat, string: cursor.string }
    const same = pending && pending.at.ref === spot.ref && pending.at.beat === spot.beat && pending.at.string === spot.string
    const combined = pending ? pending.digit * 10 + d : -1
    if (same && k.time - pending!.time <= TWO_DIGIT_MS && combined <= MAX_FRET) {
      return done([{ type: 'setNote', ...at, string: cursor.string, fret: combined }], cursor, null, true)
    }
    return done([{ type: 'setNote', ...at, string: cursor.string, fret: d }], cursor, { at: spot, digit: d, time: k.time })
  }

  switch (k.key) {
    case 'ArrowUp':
      return done([], { ...cursor, string: Math.max(0, cursor.string - 1) })
    case 'ArrowDown':
      return done([], { ...cursor, string: Math.min(score.tuning.length - 1, cursor.string + 1) })
    case 'ArrowLeft':
      if (cursor.beat > 0) return done([], { ...cursor, beat: cursor.beat - 1 })
      if (cursor.ref > 0) return done([], { ...cursor, ref: cursor.ref - 1, beat: beatsAt(score, cursor.ref - 1).length - 1 })
      return done([])
    case 'ArrowRight': {
      if (cursor.beat < beats.length - 1) return done([], { ...cursor, beat: cursor.beat + 1 })
      if (cursor.ref < refs.length - 1) return done([], { ...cursor, ref: cursor.ref + 1, beat: 0 })
      const measure = score.measures.find(m => m.id === measureId)!
      if (measureFill(measure, effectiveTimeSig(score, cursor.ref)) === 'under') {
        return done([{ type: 'insertBeat', measureId, at: beats.length, duration: cursor.duration }], { ...cursor, beat: cursor.beat + 1 })
      }
      const section = score.sections.find(s => s.id === ref.sectionId)!
      const newMeasureId = newId()
      const edit: Edit = { type: 'addMeasure', sectionId: section.id, at: section.measureIds.indexOf(measureId) + 1, measureId: newMeasureId }
      // Linked sections can shift earlier indices, so locate the new last ref by applying the edit.
      const after = readingOrder(applyEdit(score, edit))
      const sized: Edit = { type: 'setDuration', measureId: newMeasureId, beat: 0, duration: cursor.duration }
      return done([edit, sized], { ...cursor, ref: after.length - 1, beat: 0 })
    }
    case '-': {
      const v = Math.min(64, beat.duration.value * 2) as DurationValue
      return setDur({ ...beat.duration, value: v })
    }
    case '=': {
      const v = Math.max(1, beat.duration.value / 2) as DurationValue
      return setDur({ ...beat.duration, value: v })
    }
    case '.':
      return setDur({ ...beat.duration, dots: beat.duration.dots === 0 ? 1 : 0 })
    case 'Enter':
      return done([{ type: 'insertBeat', measureId, at: cursor.beat + 1, duration: cursor.duration }], { ...cursor, beat: cursor.beat + 1 })
    case 'Delete':
      return done([{ type: 'clearNote', ...at, string: cursor.string }])
    case 'Backspace': {
      const edits: Edit[] = [{ type: 'deleteBeat', ...at }]
      if (cursor.beat > 0) return done(edits, { ...cursor, beat: cursor.beat - 1 })
      if (cursor.ref > 0) return done(edits, { ...cursor, ref: cursor.ref - 1, beat: beatsAt(score, cursor.ref - 1).length - 1 })
      return done(edits)
    }
  }

  const letter = k.key.length === 1 ? k.key.toLowerCase() : ''
  switch (letter) {
    case 't': {
      const { tuplet, ...rest } = beat.duration
      return setDur(tuplet ? rest : { ...rest, tuplet: { n: 3, of: 2 } })
    }
    case 'r':
      return done(beat.notes.map(n => ({ type: 'clearNote', ...at, string: n.string }) as Edit))
    case 'p':
      return done([{ type: 'togglePalmMute', ...at }])
    case 's':
      return done([{ type: 'toggleSlide', ...at, string: cursor.string }])
    case 'b':
      return done([{ type: 'toggleBend', ...at, string: cursor.string }])
  }
  const flag = FLAG_KEYS[letter]
  if (flag) return done([{ type: 'toggleNoteFlag', ...at, string: cursor.string, flag }])
  return unhandled
}
