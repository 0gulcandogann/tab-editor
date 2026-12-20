import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, newId, type Score } from '../../src/core/model'
import { readingOrder } from '../../src/core/order'
import { TUNINGS } from '../../src/core/tuning'

const setup = () => {
  const s = createScore()
  return { s, measureId: s.measures[0]!.id }
}
const beats = (s: Score, i = 0) => s.measures[i]!.voices[0]!.beats

test('setNote on a rest beat makes it a note beat; same string replaces', () => {
  const { s, measureId } = setup()
  let t = applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 5, fret: 3 })
  t = applyEdit(t, { type: 'setNote', measureId, beat: 0, string: 5, fret: 5 })
  expect(beats(t)[0]!.rest).toBe(false)
  expect(beats(t)[0]!.notes).toEqual([{ string: 5, fret: 5 }])
  t = applyEdit(t, { type: 'setNote', measureId, beat: 0, string: 4, fret: 7 })
  expect(beats(t)[0]!.notes).toHaveLength(2)
})

test('setNote rejects fret 25, fret -1 and string 6 on a 6-string tuning', () => {
  const { s, measureId } = setup()
  expect(() => applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 0, fret: 25 })).toThrow(RangeError)
  expect(() => applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 0, fret: -1 })).toThrow(RangeError)
  expect(() => applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 6, fret: 0 })).toThrow(RangeError)
  expect(() => applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 0, fret: 24 })).not.toThrow()
})

test('clearNote of the last note turns the beat into a rest', () => {
  const { s, measureId } = setup()
  let t = applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 2, fret: 4 })
  t = applyEdit(t, { type: 'clearNote', measureId, beat: 0, string: 2 })
  expect(beats(t)[0]).toMatchObject({ rest: true, notes: [] })
})

test('insertBeat adds a rest beat with the given duration at the position', () => {
  const { s, measureId } = setup()
  const t = applyEdit(s, { type: 'insertBeat', measureId, at: 1, duration: { value: 8, dots: 0 } })
  expect(beats(t)).toHaveLength(2)
  expect(beats(t)[1]).toMatchObject({ rest: true, duration: { value: 8, dots: 0 } })
})

test('deleteBeat of the only beat leaves one quarter rest', () => {
  const { s, measureId } = setup()
  let t = applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 0, fret: 1 })
  t = applyEdit(t, { type: 'setDuration', measureId, beat: 0, duration: { value: 16, dots: 0 } })
  t = applyEdit(t, { type: 'deleteBeat', measureId, beat: 0 })
  expect(beats(t)).toHaveLength(1)
  expect(beats(t)[0]).toMatchObject({ rest: true, notes: [], duration: { value: 4, dots: 0 } })
})

test('setDuration changes the duration', () => {
  const { s, measureId } = setup()
  const t = applyEdit(s, { type: 'setDuration', measureId, beat: 0, duration: { value: 8, dots: 1 } })
  expect(beats(t)[0]!.duration).toEqual({ value: 8, dots: 1 })
})

test('toggles: note flags, slide, bend, palm mute; missing note is a no-op', () => {
  const { s, measureId } = setup()
  let t = applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 3, fret: 5 })
  t = applyEdit(t, { type: 'toggleNoteFlag', measureId, beat: 0, string: 3, flag: 'hammerPull' })
  t = applyEdit(t, { type: 'toggleSlide', measureId, beat: 0, string: 3 })
  t = applyEdit(t, { type: 'toggleBend', measureId, beat: 0, string: 3 })
  t = applyEdit(t, { type: 'togglePalmMute', measureId, beat: 0 })
  expect(beats(t)[0]!.notes[0]).toMatchObject({ hammerPull: true, slide: 'to-next', bend: { semitones: 2 } })
  expect(beats(t)[0]!.palmMute).toBe(true)
  t = applyEdit(t, { type: 'toggleNoteFlag', measureId, beat: 0, string: 3, flag: 'hammerPull' })
  t = applyEdit(t, { type: 'toggleSlide', measureId, beat: 0, string: 3 })
  t = applyEdit(t, { type: 'toggleBend', measureId, beat: 0, string: 3 })
  expect(beats(t)[0]!.notes[0]).toEqual({ string: 3, fret: 5 })
  const u = applyEdit(t, { type: 'toggleNoteFlag', measureId, beat: 0, string: 0, flag: 'vibrato' })
  expect(u).toEqual(t)
})

test('addMeasure inserts an empty measure into the section', () => {
  const { s } = setup()
  const sectionId = s.sections[0]!.id
  const t = applyEdit(s, { type: 'addMeasure', sectionId, at: 1 })
  expect(t.measures).toHaveLength(2)
  expect(t.sections[0]!.measureIds).toEqual([s.measures[0]!.id, t.measures[1]!.id])
  expect(t.measures[1]!.voices[0]!.beats).toHaveLength(1)
})

test('addMeasure uses the given measureId so re-applying is deterministic', () => {
  const { s } = setup()
  const e: Edit = { type: 'addMeasure', sectionId: s.sections[0]!.id, at: 1, measureId: 'm-new' }
  expect(applyEdit(s, e).sections[0]!.measureIds[1]).toBe('m-new')
  expect(applyEdit(s, e)).toEqual(applyEdit(s, e))
})

test('setTuning changes tuning and keeps frets', () => {
  const { s, measureId } = setup()
  let t = applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 5, fret: 3 })
  t = applyEdit(t, { type: 'setTuning', tuning: TUNINGS['Drop C']! })
  expect(t.tuning).toEqual(TUNINGS['Drop C'])
  expect(beats(t)[0]!.notes).toEqual([{ string: 5, fret: 3 }])
})

test('setKeySignature sets and validates', () => {
  const { s } = setup()
  expect(applyEdit(s, { type: 'setKeySignature', keySignature: 3 }).keySignature).toBe(3)
  expect(applyEdit(s, { type: 'setKeySignature', keySignature: -7 }).keySignature).toBe(-7)
  expect(() => applyEdit(s, { type: 'setKeySignature', keySignature: 8 })).toThrow(RangeError)
  expect(() => applyEdit(s, { type: 'setKeySignature', keySignature: -8 })).toThrow(RangeError)
  expect(() => applyEdit(s, { type: 'setKeySignature', keySignature: 1.5 })).toThrow(RangeError)
})

test('applyEdit does not mutate its input', () => {
  const { s, measureId } = setup()
  const before = structuredClone(s)
  applyEdit(s, { type: 'setNote', measureId, beat: 0, string: 0, fret: 3 })
  applyEdit(s, { type: 'addMeasure', sectionId: s.sections[0]!.id, at: 0 })
  expect(s).toEqual(before)
})

test('linked section: editing a measure changes every placement of it', () => {
  const s = createScore()
  s.songOrder.push({ id: newId(), sectionId: s.sections[0]!.id, repeat: 1 })
  const refs = readingOrder(s)
  expect(refs).toHaveLength(2)
  const t = applyEdit(s, { type: 'setNote', measureId: refs[1]!.measureId, beat: 0, string: 0, fret: 9 })
  for (const r of readingOrder(t)) {
    const m = t.measures.find(x => x.id === r.measureId)!
    expect(m.voices[0]!.beats[0]!.notes).toEqual([{ string: 0, fret: 9 }])
  }
})

test('unknown measure id throws', () => {
  const { s } = setup()
  const e: Edit = { type: 'setNote', measureId: 'nope', beat: 0, string: 0, fret: 0 }
  expect(() => applyEdit(s, e)).toThrow()
})

test('setTuning refuses fewer strings than the notes use', () => {
  let s = createScore({ tuning: [64, 59, 55, 50, 45, 40, 35] })
  s = applyEdit(s, { type: 'setNote', measureId: s.measures[0]!.id, beat: 0, string: 6, fret: 2 })
  expect(() => applyEdit(s, { type: 'setTuning', tuning: [64, 59, 55, 50, 45, 40] })).toThrow(RangeError)
})
