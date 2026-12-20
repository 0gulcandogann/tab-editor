import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type Measure, type Score } from '../../src/core/model'
import { effectiveTimeSig, readingOrder } from '../../src/core/order'

const apply = (s: Score, ...e: Edit[]) => e.reduce(applyEdit, s)
const meters = (s: Score) => readingOrder(s).map((_, i) => { const t = effectiveTimeSig(s, i); return `${t.num}/${t.den}` })
const clip = (s: Score): Measure[] => [structuredClone(s.measures[0]!)]

/** Riff with measures A0..A{n-1} (fret = index on string 0). */
function riff(n: number): Score {
  let s = createScore()
  const sec = s.sections[0]!.id
  for (let i = 1; i < n; i++) s = apply(s, { type: 'addMeasure', sectionId: sec, at: i, measureId: `A${i}` })
  s.sections[0]!.measureIds.forEach((id, i) => (s = apply(s, { type: 'setNote', measureId: id, beat: 0, string: 0, fret: i })))
  return s
}
const frets = (s: Score) => readingOrder(s).map(r => s.measures.find(m => m.id === r.measureId)!.voices[0]!.beats[0]!.notes[0]?.fret ?? null)

test('insertMeasures copies with deterministic ids; pasting the same clip twice never collides', () => {
  let s = riff(2)
  const sec = s.sections[0]!.id
  const c = clip(s)
  s = apply(s, { type: 'insertMeasures', sectionId: sec, at: 2, pasteId: 'P1', measures: c })
  s = apply(s, { type: 'insertMeasures', sectionId: sec, at: 3, pasteId: 'P2', measures: c })
  expect(s.sections[0]!.measureIds.slice(2)).toEqual(['P1.0', 'P2.0'])
  expect(s.measures.find(m => m.id === 'P1.0')!.voices[0]!.beats[0]!.id).toBe('P1.0.0')
  expect(frets(s)).toEqual([0, 1, 0, 0])
  expect(() => apply(s, { type: 'insertMeasures', sectionId: sec, at: 0, pasteId: 'P1', measures: c })).toThrow()
})

test('insertMeasures into a linked section shows in both placements', () => {
  let s = riff(1)
  const sec = s.sections[0]!.id
  s = apply(s, { type: 'placeSection', sectionId: sec, placementId: 'Q', at: 1 })
  s = apply(s, { type: 'insertMeasures', sectionId: sec, at: 1, pasteId: 'P', measures: clip(s) })
  expect(readingOrder(s).map(r => r.measureId).filter(id => id === 'P.0')).toHaveLength(2)
})

test('insertMeasures at index 0 keeps the section meter on the new first measure', () => {
  let s = riff(1)
  s = apply(s, { type: 'setTimeSignature', measureId: s.measures[0]!.id, timeSignature: { num: 6, den: 8 } })
  const c = clip(s)
  delete c[0]!.timeSignature
  s = apply(s, { type: 'insertMeasures', sectionId: s.sections[0]!.id, at: 0, pasteId: 'P', measures: c })
  expect(meters(s)).toEqual(['6/8', '6/8'])
})

test('clearMeasure leaves one quarter rest and keeps the meter field', () => {
  let s = riff(1)
  const id = s.measures[0]!.id
  s = apply(s, { type: 'clearMeasure', measureId: id })
  const m = s.measures[0]!
  expect(m.voices[0]!.beats).toEqual([{ id: `${id}.0`, duration: { value: 4, dots: 0 }, rest: true, notes: [] }])
  expect(m.timeSignature).toEqual({ num: 4, den: 4 })
})

test('splitSection in the middle: before/new/rest sections and placements, names, ids', () => {
  let s = riff(4)
  const sec = s.sections[0]!.id, p = s.songOrder[0]!.id
  s = apply(s, { type: 'splitSection', sectionId: sec, from: 1, to: 2, newSectionId: 'G', restSectionId: 'R', name: 'Section 2' })
  expect(s.sections.map(x => [x.id, x.name, x.measureIds.length])).toEqual([[sec, 'Riff 1', 1], ['G', 'Section 2', 2], ['R', 'Riff 1 (2)', 1]])
  expect(s.songOrder.map(x => [x.id, x.sectionId])).toEqual([[p, sec], [`${p}.G`, 'G'], [`${p}.R`, 'R']])
  expect(frets(s)).toEqual([0, 1, 2, 3])
  expect(meters(s)).toEqual(['4/4', '4/4', '4/4', '4/4'])
  expect(s.measures.find(m => m.id === 'A1')!.timeSignature).toEqual({ num: 4, den: 4 })
})

test('splitSection on a linked section splits every placement the same way; meters unchanged', () => {
  let s = riff(3)
  const sec = s.sections[0]!.id
  s = apply(s,
    { type: 'setTimeSignature', measureId: 'A2', timeSignature: { num: 7, den: 8 } },
    { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 },
    { type: 'placeSection', sectionId: sec, placementId: 'Q', at: 2 })
  const before = { m: meters(s), f: frets(s) }
  s = apply(s, { type: 'splitSection', sectionId: sec, from: 2, to: 2, newSectionId: 'G', restSectionId: 'R', name: 'X' })
  expect(meters(s)).toEqual(before.m)
  expect(frets(s)).toEqual(before.f)
  expect(s.songOrder.map(x => x.sectionId)).toEqual([sec, 'G', 'V', sec, 'G'])
  expect(s.sections.find(x => x.id === 'R')).toBeUndefined()
})

test('splitSection from 0 reuses the placement id for the new section', () => {
  let s = riff(3)
  const sec = s.sections[0]!.id, p = s.songOrder[0]!.id
  s = apply(s, { type: 'splitSection', sectionId: sec, from: 0, to: 0, newSectionId: 'G', restSectionId: 'R', name: 'X' })
  expect(s.songOrder.map(x => [x.id, x.sectionId])).toEqual([[p, 'G'], [`${p}.R`, 'R']])
  expect(s.sections.find(x => x.id === sec)).toBeUndefined()
  expect(frets(s)).toEqual([0, 1, 2])
})

test('splitSection refuses the whole section and repeated placements', () => {
  const s = riff(2)
  const sec = s.sections[0]!.id
  expect(() => apply(s, { type: 'splitSection', sectionId: sec, from: 0, to: 1, newSectionId: 'G', restSectionId: 'R', name: 'X' })).toThrow(RangeError)
  const r = apply(s, { type: 'setRepeat', placementId: s.songOrder[0]!.id, repeat: 2 })
  expect(() => apply(r, { type: 'splitSection', sectionId: sec, from: 1, to: 1, newSectionId: 'G', restSectionId: 'R', name: 'X' })).toThrow(RangeError)
  expect(() => apply(s, { type: 'splitSection', sectionId: sec, from: 1, to: 5, newSectionId: 'G', restSectionId: 'R', name: 'X' })).toThrow(RangeError)
})

test('a paste never re-meters the bars after it, and pasted bars keep the meter they were written in', () => {
  // 3/4 section B0..B2, paste a 4/4 bar after B0
  let s = riff(3)
  s = apply(s, { type: 'setTimeSignature', measureId: s.measures[0]!.id, timeSignature: { num: 3, den: 4 } })
  const four = structuredClone(s.measures[0]!)
  four.timeSignature = { num: 4, den: 4 }
  s = apply(s, { type: 'insertMeasures', sectionId: s.sections[0]!.id, at: 1, pasteId: 'P', measures: [four] })
  expect(meters(s)).toEqual(['3/4', '4/4', '3/4', '3/4'])
})

test('splitting twice in a row never collides', () => {
  let s = riff(4)
  const sec = s.sections[0]!.id
  s = apply(s, { type: 'splitSection', sectionId: sec, from: 0, to: 1, newSectionId: 'G1', restSectionId: 'R1', name: 'X' })
  s = apply(s, { type: 'splitSection', sectionId: 'G1', from: 0, to: 0, newSectionId: 'G2', restSectionId: 'R2', name: 'Y' })
  s = apply(s, { type: 'splitSection', sectionId: 'R1', from: 1, to: 1, newSectionId: 'G3', restSectionId: 'R3', name: 'Z' })
  expect(frets(s)).toEqual([0, 1, 2, 3])
  expect(new Set(s.songOrder.map(p => p.id)).size).toBe(s.songOrder.length)
})
