import { createScore, emptyMeasure, newId, type Score } from '../../src/core/model'
import { TUNINGS, soundingPitch } from '../../src/core/tuning'
import { readingOrder, effectiveTimeSig } from '../../src/core/order'

test('createScore: one section "Riff 1", one placement, one 4/4 measure with a quarter rest', () => {
  const s = createScore()
  expect(s.sections.map(x => x.name)).toEqual(['Riff 1'])
  expect(s.songOrder).toHaveLength(1)
  expect(s.songOrder[0]!.repeat).toBe(1)
  expect(s.songOrder[0]!.sectionId).toBe(s.sections[0]!.id)
  expect(s.sections[0]!.measureIds).toEqual([s.measures[0]!.id])
  expect(s.measures[0]!.timeSignature).toEqual({ num: 4, den: 4 })
  expect(s.measures[0]!.voices[0]!.beats).toMatchObject([{ rest: true, notes: [], duration: { value: 4, dots: 0 } }])
  expect(s.tuning).toEqual(TUNINGS['Standard E'])
  expect(s.capo).toBe(0)
})

test('createScore accepts a tuning', () => {
  expect(createScore({ tuning: TUNINGS['Drop C'] }).tuning).toEqual([62, 57, 53, 48, 43, 36])
})

test('emptyMeasure has no time signature and one quarter rest; ids are unique', () => {
  const m = emptyMeasure()
  expect(m.timeSignature).toBeUndefined()
  expect(m.voices[0]!.beats).toHaveLength(1)
  expect(newId()).not.toBe(newId())
})

test('tunings (MIDI, high→low)', () => {
  expect(TUNINGS['Standard E']).toEqual([64, 59, 55, 50, 45, 40])
  expect(TUNINGS['Drop D']).toEqual([64, 59, 55, 50, 45, 38])
  expect(TUNINGS['D Standard']).toEqual([62, 57, 53, 48, 43, 38])
  expect(TUNINGS['Drop C']).toEqual([62, 57, 53, 48, 43, 36])
  expect(TUNINGS['C Standard']).toEqual([60, 55, 51, 46, 41, 36])
})

test('soundingPitch includes capo', () => {
  const s: Score = { ...createScore({ tuning: TUNINGS['Drop C'] }), capo: 2 }
  expect(soundingPitch(s, 5, 3)).toBe(36 + 2 + 3)
  expect(soundingPitch(s, 0, 0)).toBe(62 + 2)
})

function linkedScore(): Score {
  const s = createScore()
  const m1 = s.measures[0]!
  m1.timeSignature = { num: 7, den: 8 }
  const m2 = emptyMeasure(), m3 = emptyMeasure()
  const A = s.sections[0]!
  A.measureIds = [m1.id, m2.id]
  const B = { id: newId(), name: 'B', measureIds: [m3.id] }
  s.sections.push(B)
  s.measures.push(m2, m3)
  s.songOrder = [
    { id: newId(), sectionId: A.id, repeat: 1 },
    { id: newId(), sectionId: B.id, repeat: 2 },
    { id: newId(), sectionId: A.id, repeat: 1 },
  ]
  return s
}

test('readingOrder lists a linked section at each placement, repeats not expanded', () => {
  const s = linkedScore()
  const [m1, m2, m3] = s.measures
  expect(readingOrder(s).map(r => r.measureId)).toEqual([m1!.id, m2!.id, m3!.id, m1!.id, m2!.id])
  expect(readingOrder(s)[3]!.placementId).toBe(s.songOrder[2]!.id)
})

test('effectiveTimeSig carries forward and defaults to 4/4', () => {
  const s = linkedScore()
  expect(effectiveTimeSig(s, 2)).toEqual({ num: 7, den: 8 })
  s.measures[0]!.timeSignature = undefined
  expect(effectiveTimeSig(s, 2)).toEqual({ num: 4, den: 4 })
})
