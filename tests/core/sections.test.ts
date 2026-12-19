import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type Score } from '../../src/core/model'
import { effectiveTimeSig, readingOrder } from '../../src/core/order'
import { createStore } from '../../src/core/store'

const apply = (s: Score, ...edits: Edit[]) => edits.reduce(applyEdit, s)
const first = (s: Score) => ({ sectionId: s.sections[0]!.id, placementId: s.songOrder[0]!.id, measureId: s.measures[0]!.id })

test('addSection creates a section with one empty measure at the given place', () => {
  const s = createScore()
  const t = apply(s, { type: 'addSection', sectionId: 'S2', name: 'Verse', measureId: 'M2', placementId: 'P2', at: 0 })
  expect(t.sections.find(x => x.id === 'S2')).toEqual({ id: 'S2', name: 'Verse', measureIds: ['M2'] })
  expect(t.songOrder[0]).toEqual({ id: 'P2', sectionId: 'S2', repeat: 1 })
  expect(t.measures.find(m => m.id === 'M2')!.voices[0]!.beats).toHaveLength(1)
  expect(() => apply(t, { type: 'addSection', sectionId: 'S2', name: 'x', measureId: 'M3', placementId: 'P3', at: 0 })).toThrow()
})

test('renameSection trims, rejects empty', () => {
  const s = createScore()
  const { sectionId } = first(s)
  expect(apply(s, { type: 'renameSection', sectionId, name: '  Intro ' }).sections[0]!.name).toBe('Intro')
  expect(() => apply(s, { type: 'renameSection', sectionId, name: '   ' })).toThrow(RangeError)
})

test('placeSection links: both placements share measureIds', () => {
  const s = createScore()
  const { sectionId, measureId } = first(s)
  const t = apply(s, { type: 'placeSection', sectionId, placementId: 'P2', at: 1 })
  expect(t.songOrder.map(p => p.sectionId)).toEqual([sectionId, sectionId])
  expect(readingOrder(t).map(r => r.measureId)).toEqual([measureId, measureId])
  expect(() => apply(s, { type: 'placeSection', sectionId: 'nope', placementId: 'P3', at: 0 })).toThrow()
})

test('movePlacement reorders (to = final index, clamped)', () => {
  let s = createScore()
  s = apply(s,
    { type: 'addSection', sectionId: 'B', name: 'B', measureId: 'MB', placementId: 'PB', at: 1 },
    { type: 'addSection', sectionId: 'C', name: 'C', measureId: 'MC', placementId: 'PC', at: 2 })
  const a = s.songOrder[0]!.id
  expect(apply(s, { type: 'movePlacement', placementId: a, to: 2 }).songOrder.map(p => p.id)).toEqual(['PB', 'PC', a])
  expect(apply(s, { type: 'movePlacement', placementId: 'PC', to: -5 }).songOrder.map(p => p.id)).toEqual(['PC', a, 'PB'])
  expect(apply(s, { type: 'movePlacement', placementId: 'PB', to: 99 }).songOrder.map(p => p.id)).toEqual([a, 'PC', 'PB'])
})

test('removePlacement keeps a section placed elsewhere, drops it and its measures when unused', () => {
  const s = createScore()
  const { sectionId, placementId, measureId } = first(s)
  let t = apply(s, { type: 'placeSection', sectionId, placementId: 'P2', at: 1 }, { type: 'addSection', sectionId: 'B', name: 'B', measureId: 'MB', placementId: 'PB', at: 2 })
  t = apply(t, { type: 'removePlacement', placementId })
  expect(t.sections.map(x => x.id)).toContain(sectionId)
  t = apply(t, { type: 'removePlacement', placementId: 'P2' })
  expect(t.sections.map(x => x.id)).toEqual(['B'])
  expect(t.measures.map(m => m.id)).toEqual(['MB'])
  expect(measureId).toBeTruthy()
})

test('removePlacement refuses the last placement', () => {
  const s = createScore()
  expect(() => apply(s, { type: 'removePlacement', placementId: first(s).placementId })).toThrow(RangeError)
})

test('setRepeat 1..16 only', () => {
  const s = createScore()
  const { placementId } = first(s)
  expect(apply(s, { type: 'setRepeat', placementId, repeat: 3 }).songOrder[0]!.repeat).toBe(3)
  for (const bad of [0, 17, 2.5]) expect(() => apply(s, { type: 'setRepeat', placementId, repeat: bad })).toThrow(RangeError)
})

test('unlinkPlacement copies measures with deterministic ids; editing the copy leaves the original', () => {
  let s = createScore()
  const { sectionId, measureId } = first(s)
  s = apply(s,
    { type: 'setNote', measureId, beat: 0, string: 0, fret: 5 },
    { type: 'addMeasure', sectionId, at: 1, measureId: 'M1' },
    { type: 'placeSection', sectionId, placementId: 'P2', at: 1 })
  const t = apply(s, { type: 'unlinkPlacement', placementId: 'P2', sectionId: 'COPY' })
  const copy = t.sections.find(x => x.id === 'COPY')!
  expect(copy.name).toBe('Riff 1 (copy)')
  expect(copy.measureIds).toEqual(['COPY.0', 'COPY.1'])
  expect(t.songOrder[1]!.sectionId).toBe('COPY')
  const cm = t.measures.find(m => m.id === 'COPY.0')!
  expect(cm.voices[0]!.beats[0]!.id).toBe('COPY.0.0')
  expect(cm.voices[0]!.beats[0]!.notes).toEqual([{ string: 0, fret: 5 }])
  const u = apply(t, { type: 'setNote', measureId: 'COPY.0', beat: 0, string: 0, fret: 7 })
  expect(u.measures.find(m => m.id === measureId)!.voices[0]!.beats[0]!.notes[0]!.fret).toBe(5)
})

test('unlinkPlacement refuses a section placed only once', () => {
  const s = createScore()
  expect(() => apply(s, { type: 'unlinkPlacement', placementId: first(s).placementId, sectionId: 'X' })).toThrow(RangeError)
})

test('deleteMeasure removes from section and measures; refuses the last measure', () => {
  let s = createScore()
  const { sectionId, measureId } = first(s)
  expect(() => apply(s, { type: 'deleteMeasure', measureId })).toThrow(RangeError)
  s = apply(s, { type: 'addMeasure', sectionId, at: 1, measureId: 'M1' })
  const t = apply(s, { type: 'deleteMeasure', measureId: 'M1' })
  expect(t.sections[0]!.measureIds).toEqual([measureId])
  expect(t.measures.map(m => m.id)).toEqual([measureId])
})

test('setTimeSignature carries forward and cleans up duplicates', () => {
  let s = createScore()
  const { sectionId } = first(s)
  s = apply(s, { type: 'addMeasure', sectionId, at: 1, measureId: 'M2' }, { type: 'addMeasure', sectionId, at: 2, measureId: 'M3' })
  let t = apply(s, { type: 'setTimeSignature', measureId: 'M2', timeSignature: { num: 7, den: 8 } })
  expect([0, 1, 2].map(i => effectiveTimeSig(t, i))).toEqual([{ num: 4, den: 4 }, { num: 7, den: 8 }, { num: 7, den: 8 }])
  expect(() => apply(t, { type: 'setTimeSignature', measureId: 'M3', timeSignature: { num: 7, den: 8 } })).toThrow(RangeError)
  expect(t.measures.find(m => m.id === 'M3')!.timeSignature).toBeUndefined()
  t = apply(t, { type: 'setTimeSignature', measureId: 'M2', timeSignature: { num: 4, den: 4 } })
  expect(t.measures.find(m => m.id === 'M2')!.timeSignature).toBeUndefined()
  expect(() => apply(s, { type: 'setTimeSignature', measureId: 'M2', timeSignature: { num: 0, den: 4 } })).toThrow(RangeError)
  expect(() => apply(s, { type: 'setTimeSignature', measureId: 'M2', timeSignature: { num: 4, den: 3 } })).toThrow(RangeError)
  expect(() => apply(s, { type: 'setTimeSignature', measureId: 'M2', timeSignature: { num: 33, den: 4 } })).toThrow(RangeError)
})

test('store: a refused edit records nothing', () => {
  const s = createScore()
  const store = createStore(s)
  expect(() => store.apply([{ type: 'removePlacement', placementId: first(s).placementId }])).toThrow(RangeError)
  expect(store.canUndo()).toBe(false)
})

const meters = (s: Score) => readingOrder(s).map((_, i) => { const t = effectiveTimeSig(s, i); return `${t.num}/${t.den}` })

test('a section keeps its own meter wherever it is placed (linked Chorus after a 7/8 Verse)', () => {
  let s = createScore()
  s = apply(s,
    { type: 'addSection', sectionId: 'C', name: 'Chorus', measureId: 'C1', placementId: 'PC', at: 1 },
    { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 2 },
    { type: 'setTimeSignature', measureId: 'V1', timeSignature: { num: 7, den: 8 } },
    { type: 'placeSection', sectionId: 'C', placementId: 'PC2', at: 3 })
  expect(meters(s)).toEqual(['4/4', '4/4', '7/8', '4/4'])
  // resetting the first Riff to 3/4 and back never changes other placements
  const riff = s.measures[0]!.id
  s = apply(s, { type: 'setTimeSignature', measureId: riff, timeSignature: { num: 3, den: 4 } })
  expect(meters(s)).toEqual(['3/4', '4/4', '7/8', '4/4'])
  s = apply(s, { type: 'setTimeSignature', measureId: riff, timeSignature: { num: 4, den: 4 } })
  expect(meters(s)).toEqual(['4/4', '4/4', '7/8', '4/4'])
})

test('a new section takes the meter in effect where it is inserted, and keeps it', () => {
  let s = createScore()
  s = apply(s, { type: 'setTimeSignature', measureId: s.measures[0]!.id, timeSignature: { num: 3, den: 4 } })
  s = apply(s, { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 })
  expect(meters(s)).toEqual(['3/4', '3/4'])
  s = apply(s, { type: 'removePlacement', placementId: s.songOrder[0]!.id })
  expect(meters(s)).toEqual(['3/4'])
})

test('moving a 7/8 section does not re-meter the section after it', () => {
  let s = createScore()
  s = apply(s,
    { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 },
    { type: 'setTimeSignature', measureId: 'V1', timeSignature: { num: 7, den: 8 } },
    { type: 'addSection', sectionId: 'C', name: 'Chorus', measureId: 'C1', placementId: 'PC', at: 2 })
  expect(meters(s)).toEqual(['4/4', '7/8', '7/8'])
  s = apply(s, { type: 'movePlacement', placementId: 'PV', to: 2 })
  expect(meters(s)).toEqual(['4/4', '7/8', '7/8'])
})

test('deleting a measure that carries a meter change keeps the change for the bars after it', () => {
  let s = createScore()
  const sec = s.sections[0]!.id
  s = apply(s,
    { type: 'addMeasure', sectionId: sec, at: 1, measureId: 'M2' },
    { type: 'addMeasure', sectionId: sec, at: 2, measureId: 'M3' },
    { type: 'setTimeSignature', measureId: 'M2', timeSignature: { num: 7, den: 8 } })
  s = apply(s, { type: 'deleteMeasure', measureId: 'M2' })
  expect(meters(s)).toEqual(['4/4', '7/8'])
  // deleting the first measure moves its meter to the new first measure
  let t = createScore()
  const tsec = t.sections[0]!.id
  t = apply(t, { type: 'setTimeSignature', measureId: t.measures[0]!.id, timeSignature: { num: 5, den: 4 } }, { type: 'addMeasure', sectionId: tsec, at: 1, measureId: 'N2' })
  t = apply(t, { type: 'deleteMeasure', measureId: t.sections[0]!.measureIds[0]! })
  expect(t.measures.find(m => m.id === 'N2')!.timeSignature).toEqual({ num: 5, den: 4 })
})

test('a measure inserted at the start of a section takes over the section meter', () => {
  let s = createScore()
  const sec = s.sections[0]!.id
  s = apply(s, { type: 'setTimeSignature', measureId: s.measures[0]!.id, timeSignature: { num: 6, den: 8 } })
  s = apply(s, { type: 'addMeasure', sectionId: sec, at: 0, measureId: 'M0' })
  expect(meters(s)).toEqual(['6/8', '6/8'])
  expect(s.measures.find(m => m.id === 'M0')!.timeSignature).toEqual({ num: 6, den: 8 })
})

test('setTimeSignature that changes nothing is refused (no empty undo step)', () => {
  const s = createScore()
  const store = createStore(s)
  expect(() => store.apply([{ type: 'setTimeSignature', measureId: s.measures[0]!.id, timeSignature: { num: 4, den: 4 } }])).toThrow(RangeError)
  expect(store.canUndo()).toBe(false)
})
