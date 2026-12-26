import { applyEdit } from '../../src/core/edits'
import { createScore, type Score } from '../../src/core/model'
import { noteToString } from '../../src/editor/beats'
import { handleKey, initialCursor, type Cursor, type PendingDigit } from '../../src/editor/keymap'

/** Types keys ('H' = Shift+H, '>' = →, '+' waits a second) and gives the song, and the undo steps it took. */
function type(keys: string[], from: Score = createScore()) {
  let score = from, cursor: Cursor = initialCursor(), pending: PendingDigit | null = null, time = 0, steps = 0
  for (const k of keys) {
    if (k === '+') { time += 1000; continue }
    const shift = /^[A-Z]$/.test(k), r = handleKey(score, cursor, pending, { key: k === '>' ? 'ArrowRight' : k, ctrl: false, shift, alt: false, time: time += 10 })
    expect(r.handled, k).toBe(true)
    if (r.edits.length && !r.mergeWithPrevious) steps++
    score = r.edits.reduce(applyEdit, score)
    cursor = r.cursor
    pending = r.pending
  }
  return { score, steps, pending, beats: score.measures[0]!.voices[0]!.beats, note: score.measures[0]!.voices[0]!.beats[0]!.notes[0], cursor }
}

test('A adds a grace note and the digits after it are its fret, in one undo step', () => {
  expect(type(['7', 'a']).note).toEqual({ string: 0, fret: 7, grace: { fret: 5 } })
  const r = type(['7', '+', 'a', '1', '0'])
  expect(r.note).toEqual({ string: 0, fret: 7, grace: { fret: 10 } })
  expect(r.steps).toBe(2)
})
test('A again makes it a slide with the same fret, and then takes it away', () => {
  expect(type(['7', 'a', '3', 'a']).note!.grace).toEqual({ fret: 3, slide: true })
  expect(type(['7', 'a', '3', 'a', 'a']).note).toEqual({ string: 0, fret: 7 })
})
test('a digit typed later is the note itself again', () => {
  expect(type(['7', 'a', '3', '+', '9']).note!.fret).toBe(9)
  expect(type(['7', 'a', '3', '>', '9']).beats.map(b => b.notes[0]!.fret)).toEqual([7, 9])
})
test('on an open string and at the last fret the other note is still on the neck', () => {
  expect(type(['0', 'a']).note!.grace).toEqual({ fret: 2 })
  expect(type(['2', '4', 'V']).note!.trill).toEqual({ fret: 22 })
})
test('Shift+V is a trill, Shift+H a tap, Shift+N a pinch harmonic; without a note nothing happens', () => {
  expect(type(['7', 'V', '9']).note).toEqual({ string: 0, fret: 7, trill: { fret: 9 } })
  expect(type(['7', 'V', '9', 'V']).note).toEqual({ string: 0, fret: 7 })
  expect(type(['7', 'H', 'n', 'N']).note).toEqual({ string: 0, fret: 7, tap: true, pinch: true })
  expect(type(['a', 'V', 'H', 'N', 'm', 'w']).score).toEqual(createScoreLike(type([]).score))
})
const createScoreLike = (s: Score) => ({ ...s, measures: expect.anything(), sections: expect.anything(), songOrder: expect.anything() })
test('M and W go through their steps and off again', () => {
  const at = (n: number, key: string) => type(['7', ...Array<string>(n).fill(key)]).beats[0]!
  expect([1, 2, 3, 4].map(n => at(n, 'm').tremolo)).toEqual([16, 32, 8, undefined])
  expect([1, 2, 3, 4, 5].map(n => at(n, 'w').whammy)).toEqual([{ semitones: -1, back: true }, { semitones: -2, back: true }, { semitones: -2 }, { semitones: -4 }, undefined])
})
test('on selected beats M, W and Shift+H work on all of them', () => {
  const { score } = type(['7', '>', '5', '>', '3']), sel: Cursor = { ...initialCursor(), beat: 2, from: { ref: 0, beat: 0 } }
  const on = (key: string, shift = false) => handleKey(score, sel, null, { key, ctrl: false, shift, alt: false, time: 0 }).edits.reduce(applyEdit, score).measures[0]!.voices[0]!.beats
  expect(on('m').map(b => b.tremolo)).toEqual([16, 16, 16])
  expect(on('w').map(b => b.whammy?.semitones)).toEqual([-1, -1, -1])
  expect(on('H', true).map(b => b.notes[0]!.tap)).toEqual([true, true, true])
})

test('a note moved to another string with its sound takes its grace note and trill along', () => {
  const { score, cursor } = type(['7', 'a', '5', '+', 'V', '9']), r = noteToString(score, cursor, 1, true)!
  expect(r.edits.reduce(applyEdit, score).measures[0]!.voices[0]!.beats[0]!.notes[0]).toEqual({ string: 1, fret: 12, grace: { fret: 10 }, trill: { fret: 14 } })
  const high = type(['1', '8', '+', 'V', '2', '0'])
  expect(noteToString(high.score, high.cursor, 1, true)).toBeNull() // the trill would be past the last fret
})
