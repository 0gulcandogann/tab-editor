import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type Measure, type Score } from '../../src/core/model'
import { effectiveTimeSig, readingOrder } from '../../src/core/order'

const apply = (s: Score, ...e: Edit[]) => e.reduce(applyEdit, s)
const meters = (s: Score) => readingOrder(s).map((_, i) => { const t = effectiveTimeSig(s, i); return `${t.num}/${t.den}` })

/** Riff with measures A0..A{n-1} (fret = index on string 0). */
function riff(n: number): Score {
  let s = createScore()
  const sec = s.sections[0]!.id
  for (let i = 1; i < n; i++) s = apply(s, { type: 'addMeasure', sectionId: sec, at: i, measureId: `A${i}` })
  s.sections[0]!.measureIds.forEach((id, i) => (s = apply(s, { type: 'setNote', measureId: id, beat: 0, string: 0, fret: i })))
  return s
}
const frets = (s: Score) => readingOrder(s).map(r => s.measures.find(m => m.id === r.measureId)!.voices[0]!.beats[0]!.notes[0]?.fret ?? null)
function bar(fret: number): Measure {
  return { id: 'x', voices: [{ beats: [{ id: 'x.0', rest: false, duration: { value: 1, dots: 0 }, notes: [{ string: 0, fret }] }] }] }
}

test('replaceMeasures swaps two bars for three, in every placement of a linked section', () => {
  let s = riff(4)
  const sec = s.sections[0]!.id
  s = apply(s, { type: 'placeSection', sectionId: sec, placementId: 'P2', at: 1 })
  s = apply(s, { type: 'replaceMeasures', sectionId: sec, from: 1, count: 2, pasteId: 'R', measures: [bar(10), bar(11), bar(12)] })
  expect(frets(s)).toEqual([0, 10, 11, 12, 3, 0, 10, 11, 12, 3])
  expect(s.measures.some(m => m.id === 'A1' || m.id === 'A2')).toBe(false)
  expect(s.measures.find(m => m.id === 'R.2')!.voices[0]!.beats[0]!.id).toBe('R.2.0')
})

test('replaceMeasures keeps the meter of the bars after it and of the section start', () => {
  let s = riff(3)
  const sec = s.sections[0]!.id
  s = apply(s, { type: 'setTimeSignature', measureId: s.sections[0]!.measureIds[0]!, timeSignature: { num: 3, den: 4 } })
  s = apply(s, { type: 'setTimeSignature', measureId: 'A1', timeSignature: { num: 7, den: 8 } })
  // A1 (7/8) is replaced by a bar with no meter: A2 must stay 7/8
  s = apply(s, { type: 'replaceMeasures', sectionId: sec, from: 1, count: 1, pasteId: 'R', measures: [bar(5)] })
  expect(meters(s)).toEqual(['3/4', '3/4', '7/8'])
  // replacing the first bar keeps the section's 3/4
  s = apply(s, { type: 'replaceMeasures', sectionId: sec, from: 0, count: 1, pasteId: 'Q', measures: [bar(9)] })
  expect(meters(s)).toEqual(['3/4', '3/4', '7/8'])
})

test('replaceMeasures with count 0 inserts; with no measures it deletes; emptying the section is refused', () => {
  let s = riff(2)
  const sec = s.sections[0]!.id
  s = apply(s, { type: 'replaceMeasures', sectionId: sec, from: 1, count: 0, pasteId: 'I', measures: [bar(7)] })
  expect(frets(s)).toEqual([0, 7, 1])
  s = apply(s, { type: 'replaceMeasures', sectionId: sec, from: 1, count: 1, pasteId: 'D', measures: [] })
  expect(frets(s)).toEqual([0, 1])
  expect(() => apply(s, { type: 'replaceMeasures', sectionId: sec, from: 0, count: 2, pasteId: 'E', measures: [] })).toThrow(RangeError)
})

test('replaceMeasures refuses a range outside the section', () => {
  const s = riff(2)
  const sec = s.sections[0]!.id
  for (const [from, count] of [[-1, 1], [1, 2], [3, 0], [0.5, 1], [0, -1]] as const)
    expect(() => apply(s, { type: 'replaceMeasures', sectionId: sec, from, count, pasteId: 'Z', measures: [bar(1)] })).toThrow(RangeError)
})
