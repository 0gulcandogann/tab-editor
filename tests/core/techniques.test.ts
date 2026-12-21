import { applyEdit, bendLabel, BEND_STEPS } from '../../src/core/edits'
import { parseScore, serializeScore } from '../../src/core/format'
import { createScore, type Note, type Score } from '../../src/core/model'

function withNote(): { s: Score; at: { measureId: string; beat: number; string: number } } {
  const s0 = createScore()
  const measureId = s0.measures[0]!.id
  return { s: applyEdit(s0, { type: 'setNote', measureId, beat: 0, string: 1, fret: 7 }), at: { measureId, beat: 0, string: 1 } }
}
const noteOf = (s: Score) => s.measures[0]!.voices[0]!.beats[0]!.notes.find(n => n.string === 1)!

test('setBend sets amount, release and pre-bend, and null removes it', () => {
  const { s, at } = withNote()
  const half = applyEdit(s, { type: 'setBend', ...at, bend: { semitones: 1 } })
  expect(noteOf(half).bend).toEqual({ semitones: 1 })
  const pre = applyEdit(half, { type: 'setBend', ...at, bend: { semitones: 2, release: true, pre: true } })
  expect(noteOf(pre).bend).toEqual({ semitones: 2, release: true, pre: true })
  expect(noteOf(applyEdit(pre, { type: 'setBend', ...at, bend: null })).bend).toBeUndefined()
})

test('setBend outside 0–4 semitones throws RangeError', () => {
  const { s, at } = withNote()
  expect(() => applyEdit(s, { type: 'setBend', ...at, bend: { semitones: 0 } })).toThrow(RangeError)
  expect(() => applyEdit(s, { type: 'setBend', ...at, bend: { semitones: 5 } })).toThrow(RangeError)
})

test('setSlides stores slide-in and slide-out/to-next independently', () => {
  const { s, at } = withNote()
  const both = applyEdit(s, { type: 'setSlides', ...at, slideIn: true, slide: 'to-next' })
  expect(noteOf(both)).toMatchObject({ slideIn: true, slide: 'to-next' })
  const out = applyEdit(both, { type: 'setSlides', ...at, slideIn: false, slide: 'out' })
  expect(noteOf(out).slideIn).toBeUndefined()
  expect(noteOf(out).slide).toBe('out')
  const none = applyEdit(out, { type: 'setSlides', ...at, slideIn: false, slide: null })
  expect(noteOf(none).slide).toBeUndefined()
})

test('toggleNoteFlag handles ghost and harmonic', () => {
  const { s, at } = withNote()
  const g = applyEdit(applyEdit(s, { type: 'toggleNoteFlag', ...at, flag: 'ghost' }), { type: 'toggleNoteFlag', ...at, flag: 'harmonic' })
  expect(noteOf(g)).toMatchObject({ ghost: true, harmonic: true })
})

test('the reader turns slide:"in" into slideIn, keeps bend.pre and a 1.5 semitone bend', () => {
  const { s } = withNote()
  const raw = JSON.parse(serializeScore(s))
  raw.measures[0].voices[0].beats[0].notes[0] = { string: 1, fret: 7, slide: 'in', bend: { semitones: 1.5, pre: true } }
  const n = parseScore(JSON.stringify(raw)).measures[0]!.voices[0]!.beats[0]!.notes[0]!
  expect(n.slideIn).toBe(true)
  expect(n.slide).toBeUndefined()
  expect(n.bend).toEqual({ semitones: 1.5, pre: true })
})

test('a note with every technique survives serialize → parse unchanged', () => {
  const { s } = withNote()
  const all: Note = {
    string: 1, fret: 7, tieFromPrev: true, hammerPull: true, slideIn: true, slide: 'to-next',
    bend: { semitones: 3, release: true, pre: true }, vibrato: true, dead: true, ghost: true, letRing: true, harmonic: true,
  }
  s.measures[0]!.voices[0]!.beats[0]!.notes = [all]
  expect(parseScore(serializeScore(s)).measures[0]!.voices[0]!.beats[0]!.notes[0]).toEqual(all)
})

test('bend labels and the B cycle order', () => {
  expect([0.5, 1, 2, 3, 4].map(bendLabel)).toEqual(['¼', '½', 'full', '1½', '2'])
  expect(bendLabel(1.5)).toBe('½')
  expect([...BEND_STEPS]).toEqual([2, 1, 0.5, 3, 4])
})

test('toggleSlide on a slide-out note turns it into a slide to the next note', () => {
  const { s, at } = withNote()
  const out = applyEdit(s, { type: 'setSlides', ...at, slideIn: false, slide: 'out' })
  expect(noteOf(applyEdit(out, { type: 'toggleSlide', ...at })).slide).toBe('to-next')
})
