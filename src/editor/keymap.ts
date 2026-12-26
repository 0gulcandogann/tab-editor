import { applyEdit, BEND_STEPS, MAX_FRET, type Edit } from '../core/edits'
import { measureFill } from '../core/duration'
import { newId, type Beat, type Duration, type DurationValue, type Score } from '../core/model'
import { effectiveTimeSig, readingOrder } from '../core/order'
import { initialCursor, type Cursor } from './cursor'
import { beatAt, beatRange, clearBeats, FLAG_KEYS, nextTremolo, nextWhammy, removeBeats, toolEdits } from './beats'
import { collapse, deleteSelectionEdits, makeSectionEdits, nextSectionName, selectedRange } from './selection'

export { initialCursor, type Cursor }

export const TWO_DIGIT_MS = 600

export interface PendingDigit {
  at: { ref: number; beat: number; string: number }
  /** -1 while none is typed yet */
  digit: number
  time: number
  /** the digits are for the grace note or the trill of the note there */
  into?: 'grace' | 'trill'
}

export interface KeyInput {
  key: string
  ctrl: boolean
  shift: boolean
  alt: boolean
  /** ms */
  time: number
}

/** The other fret of a trill or grace note, before one is typed. */
const besides = (fret: number, by: number) => (fret + by >= 0 && fret + by <= MAX_FRET ? fret + by : fret - by)

export interface KeyResult {
  edits: Edit[]
  cursor: Cursor
  pending: PendingDigit | null
  handled: boolean
  /** true when these edits continue the previous key's edit (second digit of a two-digit fret) */
  mergeWithPrevious: boolean
}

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
  const last = readingOrder(score).length - 1
  const result = (edits: Edit[], cursor: Cursor): KeyResult => ({ edits, cursor, pending: null, handled: true, mergeWithPrevious: false })
  const clampRef = (r: number) => Math.max(0, Math.min(r, last))
  if (!k.alt && last >= 0) {
    if (k.ctrl && k.shift && (k.key === 'ArrowLeft' || k.key === 'ArrowRight')) {
      const at = clampCursor(score, collapse(cursorIn)), len = beatsAt(score, at.ref).length
      const to = k.key === 'ArrowRight'
        ? (at.beat < len - 1 ? { ref: at.ref, beat: at.beat + 1 } : at.ref < last ? { ref: at.ref + 1, beat: 0 } : at)
        : (at.beat > 0 ? { ref: at.ref, beat: at.beat - 1 } : at.ref > 0 ? { ref: at.ref - 1, beat: beatsAt(score, at.ref - 1).length - 1 } : at)
      return result([], { ...at, ref: to.ref, beat: to.beat, from: cursorIn.from ?? { ref: at.ref, beat: at.beat } })
    }
    if (k.shift && (k.key === 'ArrowLeft' || k.key === 'ArrowRight')) {
      const anchor = clampRef(cursorIn.anchor ?? cursorIn.ref)
      const ref = clampRef(clampRef(cursorIn.ref) + (k.key === 'ArrowRight' ? 1 : -1))
      return result([], { ...collapse(cursorIn), ref, beat: 0, anchor })
    }
    if (k.ctrl && k.key.toLowerCase() === 'a') return result([], { ...collapse(cursorIn), anchor: 0, ref: last, beat: 0 })
    if (beatRange(cursorIn) && !k.ctrl) {
      if (k.key === 'Escape') return result([], collapse(cursorIn))
      if (k.key === 'Delete') return result(clearBeats(score, cursorIn), cursorIn)
      if (k.key === 'Backspace') { const r = removeBeats(score, cursorIn); return result(r.edits, r.cursor) }
    }
    // a tool works on everything that is selected
    if ((beatRange(cursorIn) || selectedRange(cursorIn)) && !k.ctrl && k.key.length === 1) {
      const edits = toolEdits(score, cursorIn, (k.shift ? 'shift+' : '') + k.key.toLowerCase())
      if (edits) return result(edits, { ...cursorIn, duration: beatAt(edits.reduce(applyEdit, score), cursorIn)?.duration ?? cursorIn.duration })
    }
    if (cursorIn.anchor !== undefined) {
      if (k.key === 'Escape') return result([], collapse(cursorIn))
      const sel = { ...cursorIn, anchor: clampRef(cursorIn.anchor), ref: clampRef(cursorIn.ref) }
      if (selectedRange(sel) && (k.key === 'Delete' || k.key === 'Backspace')) {
        const r = deleteSelectionEdits(score, sel)
        return result(r.edits, r.cursor)
      }
      if (k.ctrl && k.key.toLowerCase() === 'g') {
        const r = makeSectionEdits(score, sel, { newSectionId: newId(), restSectionId: newId() }, nextSectionName(score))
        if (!r) return { edits: [], cursor: cursorIn, pending, handled: false, mergeWithPrevious: false }
        return result(r.edits, r.cursor)
      }
    }
  }
  return handlePlain(score, collapse(cursorIn), pending, k)
}

function handlePlain(score: Score, cursorIn: Cursor, pending: PendingDigit | null, k: KeyInput): KeyResult {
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
    const combined = pending && pending.digit >= 0 ? pending.digit * 10 + d : -1
    const soon = !!same && k.time - pending!.time <= TWO_DIGIT_MS
    // after A or Shift+V the digits are for the grace note or the trill
    const into = same && pending!.into && (pending!.digit < 0 || soon) ? pending!.into : null, on = beat.notes.find(n => n.string === cursor.string)
    if (into && on) {
      const two = combined >= 0 && combined <= MAX_FRET, fret = two ? combined : d
      const edit: Edit = into === 'grace' ? { type: 'setGrace', ...at, string: cursor.string, grace: { ...on.grace, fret } } : { type: 'setTrill', ...at, string: cursor.string, fret }
      return done([edit], cursor, two ? null : { at: spot, digit: d, time: k.time, into }, true)
    }
    if (soon && combined >= 0 && combined <= MAX_FRET) {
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
  const note = beat.notes.find(n => n.string === cursor.string)
  const spot = { ref: cursor.ref, beat: cursor.beat, string: cursor.string }
  if (letter === 'v' && k.shift) {
    if (!note) return done([])
    if (note.trill) return done([{ type: 'setTrill', ...at, string: cursor.string, fret: null }])
    return done([{ type: 'setTrill', ...at, string: cursor.string, fret: besides(note.fret, 2) }], cursor, { at: spot, digit: -1, time: k.time, into: 'trill' })
  }
  switch (letter) {
    case 'a': {
      if (!note) return done([])
      // an arc → a slide → off
      const g = note.grace, grace = !g ? { fret: besides(note.fret, -2) } : g.slide ? null : { ...g, slide: true }
      return done([{ type: 'setGrace', ...at, string: cursor.string, grace }], cursor, grace ? { at: spot, digit: -1, time: k.time, into: 'grace' } : null)
    }
    case 'm':
      return done(beat.rest ? [] : [{ type: 'setTremolo', ...at, tremolo: nextTremolo(beat.tremolo) }])
    case 'w':
      return done(beat.rest ? [] : [{ type: 'setWhammy', ...at, whammy: nextWhammy(beat.whammy) }])
    case 't': {
      const { tuplet, ...rest } = beat.duration
      return setDur(tuplet ? rest : { ...rest, tuplet: { n: 3, of: 2 } })
    }
    case 'r':
      return done(beat.notes.map(n => ({ type: 'clearNote', ...at, string: n.string }) as Edit))
    case 'p':
      return done([{ type: 'togglePalmMute', ...at }])
    case 's': {
      if (!k.shift) return done([{ type: 'toggleSlide', ...at, string: cursor.string }])
      if (!note) return done([])
      // slide in → slide out → off; slide on to the next note is kept, and then only slide in toggles
      if (note.slide === 'to-next') return done([{ type: 'setSlides', ...at, string: cursor.string, slideIn: !note.slideIn, slide: 'to-next' }])
      if (note.slideIn) return done([{ type: 'setSlides', ...at, string: cursor.string, slideIn: false, slide: 'out' }])
      if (note.slide === 'out') return done([{ type: 'setSlides', ...at, string: cursor.string, slideIn: false, slide: null }])
      return done([{ type: 'setSlides', ...at, string: cursor.string, slideIn: true, slide: null }])
    }
    case 'b': {
      if (!note) return done([])
      const b = note.bend
      if (k.shift) {
        // bend → bend and release → pre-bend → bend
        if (!b) return done([])
        const next = b.release ? { semitones: b.semitones, pre: true } : b.pre ? { semitones: b.semitones } : { semitones: b.semitones, release: true }
        return done([{ type: 'setBend', ...at, string: cursor.string, bend: next }])
      }
      const i = b ? (BEND_STEPS as readonly number[]).indexOf(b.semitones) : -1
      const semis = b ? (i >= 0 ? BEND_STEPS[i + 1] : BEND_STEPS[0]) : BEND_STEPS[0]
      return done([{ type: 'setBend', ...at, string: cursor.string, bend: semis === undefined ? null : { ...b, semitones: semis } }])
    }
  }
  const flag = (k.shift ? FLAG_KEYS[`shift+${letter}`] : undefined) ?? FLAG_KEYS[letter]
  if (flag) return done([{ type: 'toggleNoteFlag', ...at, string: cursor.string, flag }])
  return unhandled
}
