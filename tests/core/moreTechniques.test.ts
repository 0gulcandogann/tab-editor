import { applyEdit, whammyLabel, WHAMMY_STEPS, type Edit } from '../../src/core/edits'
import { FormatError, parseScore, serializeScore } from '../../src/core/format'
import { createScore, type Score } from '../../src/core/model'
import { meters } from '../../src/core/order'
import { isBass, TUNINGS } from '../../src/core/tuning'

const run = (edits: Edit[], s: Score = createScore()) => edits.reduce(applyEdit, s)
const start = () => { const s = createScore(); return { s, at: { measureId: s.measures[0]!.id, beat: 0 } } }
const first = (s: Score) => s.measures[0]!.voices[0]!.beats[0]!

test('the new techniques are set, survive a file and can be taken away', () => {
  const { s, at } = start()
  const full = run([
    { type: 'setNote', ...at, string: 2, fret: 7 },
    { type: 'setGrace', ...at, string: 2, grace: { fret: 5, slide: true } },
    { type: 'setTrill', ...at, string: 2, fret: 9 },
    { type: 'toggleNoteFlag', ...at, string: 2, flag: 'tap' },
    { type: 'setTremolo', ...at, tremolo: 16 },
    { type: 'setWhammy', ...at, whammy: { semitones: -2, back: true } },
  ], s)
  const back = parseScore(serializeScore(full))
  expect(first(back)).toMatchObject({ tremolo: 16, whammy: { semitones: -2, back: true }, notes: [{ string: 2, fret: 7, grace: { fret: 5, slide: true }, trill: { fret: 9 }, tap: true }] })
  const none = run([
    { type: 'setGrace', ...at, string: 2, grace: null }, { type: 'setTrill', ...at, string: 2, fret: null }, { type: 'toggleNoteFlag', ...at, string: 2, flag: 'tap' },
    { type: 'setTremolo', ...at, tremolo: null }, { type: 'setWhammy', ...at, whammy: null },
  ], full)
  expect(first(none).notes).toEqual([{ string: 2, fret: 7 }])
  expect(first(none).tremolo ?? first(none).whammy).toBeUndefined()
})

test('a note is a natural or a pinch harmonic, never both', () => {
  const { s, at } = start()
  const n = run([{ type: 'setNote', ...at, string: 0, fret: 12 }, { type: 'toggleNoteFlag', ...at, string: 0, flag: 'harmonic' }, { type: 'toggleNoteFlag', ...at, string: 0, flag: 'pinch' }], s)
  expect(first(n).notes[0]).toEqual({ string: 0, fret: 12, pinch: true })
  expect(first(run([{ type: 'toggleNoteFlag', ...at, string: 0, flag: 'harmonic' }], n)).notes[0]).toEqual({ string: 0, fret: 12, harmonic: true })
})

test('what makes no sense is refused', () => {
  const { s, at } = start()
  const n = run([{ type: 'setNote', ...at, string: 0, fret: 12 }], s)
  expect(() => run([{ type: 'setGrace', ...at, string: 0, grace: { fret: 25 } }], n)).toThrow(RangeError)
  expect(() => run([{ type: 'setTrill', ...at, string: 0, fret: -1 }], n)).toThrow(RangeError)
  expect(() => run([{ type: 'setWhammy', ...at, whammy: { semitones: 0 } }], n)).toThrow(RangeError)
  expect(() => run([{ type: 'setTuning', tuning: [64, 200] }], n)).toThrow(RangeError)
  const bad = (change: (b: Record<string, unknown>) => void) => { const raw = JSON.parse(serializeScore(n)); change(raw.measures[0].voices[0].beats[0]); return () => parseScore(JSON.stringify(raw)) }
  expect(bad(b => { b.tremolo = 7 })).toThrow(FormatError)
  expect(bad(b => { b.whammy = { semitones: 1e9 } })).toThrow(FormatError)
  expect(bad(b => { (b.notes as Record<string, unknown>[])[0]!.grace = { fret: 'x' } })).toThrow(FormatError)
  expect(bad(b => { (b.notes as Record<string, unknown>[])[0]!.trill = 5 })).toThrow(FormatError)
})

test('a beat that becomes a rest loses what only notes can have', () => {
  const { s, at } = start()
  const n = run([{ type: 'setNote', ...at, string: 0, fret: 5 }, { type: 'setTremolo', ...at, tremolo: 32 }, { type: 'setWhammy', ...at, whammy: { semitones: -4 } }, { type: 'clearNote', ...at, string: 0 }], s)
  expect(first(n)).toMatchObject({ rest: true })
  expect(first(n).tremolo ?? first(n).whammy).toBeUndefined()
})

test('whammy amounts are written in whole tones', () => {
  expect([-1, -2, -3, -4, 2, 0.5].map(whammyLabel)).toEqual(['-½', '-1', '-1½', '-2', '+1', '+¼'])
  expect(WHAMMY_STEPS.map(w => whammyLabel(w.semitones) + (w.back ? ' dip' : ''))).toEqual(['-½ dip', '-1 dip', '-1', '-2'])
})

test('more strings keep every note, fewer are refused while notes stand on them', () => {
  const { s, at } = start()
  const low = run([{ type: 'setNote', ...at, string: 5, fret: 3 }, { type: 'setTuning', tuning: TUNINGS['7 strings, drop A']! }, { type: 'setNote', ...at, string: 6, fret: 0 }], s)
  expect(low.tuning).toHaveLength(7)
  expect(first(low).notes.map(n => n.string)).toEqual([5, 6])
  expect(() => run([{ type: 'setTuning', tuning: TUNINGS['Standard E']! }], low)).toThrow(/strings this tuning does not have/)
})

test('every preset goes from high to low; only basses are written in the bass clef', () => {
  for (const [name, t] of Object.entries(TUNINGS)) {
    expect([...t].sort((a, b) => b - a), name).toEqual(t)
    expect(isBass(t), name).toBe(name.startsWith('Bass'))
  }
})

test('bars with notes on strings the song does not have cannot get in', () => {
  const { s } = start(), seven = run([{ type: 'setTuning', tuning: TUNINGS['7 strings, standard']! }, { type: 'setNote', measureId: s.measures[0]!.id, beat: 0, string: 6, fret: 5 }], s)
  const other = createScore(), sectionId = other.sections[0]!.id, measures = seven.measures
  expect(() => run([{ type: 'insertMeasures', sectionId, at: 1, pasteId: 'p', measures }], other)).toThrow(RangeError)
  expect(() => run([{ type: 'replaceMeasures', sectionId, from: 0, count: 1, pasteId: 'p', measures }], other)).toThrow(RangeError)
})
test('a new section does not change the meter of an older one that had none of its own', () => {
  const s = createScore(); delete s.measures[0]!.timeSignature
  const after = run([{ type: 'addSection', sectionId: 'n', name: 'New', measureId: 'm', placementId: 'p', at: 0 }, { type: 'setTimeSignature', measureId: 'm', timeSignature: { num: 3, den: 4 } }], s)
  expect(meters(after)).toEqual([{ num: 3, den: 4 }, { num: 4, den: 4 }])
})
