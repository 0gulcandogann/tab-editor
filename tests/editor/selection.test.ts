import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type Score } from '../../src/core/model'
import { readingOrder } from '../../src/core/order'
import { initialCursor, type Cursor } from '../../src/editor/cursor'
import { copySelection, deleteSelectionEdits, makeSectionEdits, nextSectionName, pasteEdits, selectedRange } from '../../src/editor/selection'

const apply = (s: Score, e: Edit[]) => e.reduce(applyEdit, s)
const cur = (ref: number, anchor?: number): Cursor => ({ ...initialCursor(), ref, ...(anchor === undefined ? {} : { anchor }) })

/** One section of n measures A0..A{n-1}; fret i on string 0 of measure i. */
function riff(n: number): Score {
  let s = createScore()
  const sec = s.sections[0]!.id
  for (let i = 1; i < n; i++) s = applyEdit(s, { type: 'addMeasure', sectionId: sec, at: i, measureId: `A${i}` })
  s.sections[0]!.measureIds.forEach((id, i) => (s = applyEdit(s, { type: 'setNote', measureId: id, beat: 0, string: 0, fret: i })))
  return s
}
const frets = (s: Score) => readingOrder(s).map(r => s.measures.find(m => m.id === r.measureId)!.voices[0]!.beats[0]!.notes[0]?.fret ?? null)

test('selectedRange orders anchor and ref', () => {
  expect(selectedRange(cur(1))).toBeNull()
  expect(selectedRange(cur(1, 3))).toEqual({ from: 1, to: 3 })
  expect(selectedRange(cur(3, 1))).toEqual({ from: 1, to: 3 })
})

test('copySelection deep-copies measures in reading order', () => {
  const s = riff(3)
  const clip = copySelection(s, cur(2, 1))
  expect(clip.map(m => m.voices[0]!.beats[0]!.notes[0]!.fret)).toEqual([1, 2])
  clip[0]!.voices[0]!.beats[0]!.notes[0]!.fret = 9
  expect(frets(s)).toEqual([0, 1, 2])
  expect(copySelection(s, cur(1))).toEqual([])
})

test('deleteSelectionEdits deletes each distinct measure once (linked section twice in range)', () => {
  let s = riff(2)
  s = applyEdit(s, { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 })
  s = applyEdit(s, { type: 'placeSection', sectionId: s.sections[0]!.id, placementId: 'Q', at: 2 })
  // refs: A0 A1 V1 A0 A1 ; select refs 1..4 → A1 twice
  const { edits, cursor } = deleteSelectionEdits(s, cur(4, 1))
  const after = apply(s, edits)
  expect(readingOrder(after).map(r => r.measureId)).toEqual([s.sections[0]!.measureIds[0], 'V1', s.sections[0]!.measureIds[0]])
  expect(after.measures.find(m => m.id === 'V1')!.voices[0]!.beats).toHaveLength(1)
  expect(cursor).toMatchObject({ ref: 0, beat: 0 })
  expect(cursor.anchor).toBeUndefined()
})

test('deleteSelectionEdits on a whole section keeps one cleared measure', () => {
  const s = riff(3)
  const after = apply(s, deleteSelectionEdits(s, cur(2, 0)).edits)
  expect(after.sections[0]!.measureIds).toHaveLength(1)
  expect(frets(after)).toEqual([null])
})

test('pasteEdits inserts after the cursor; with a selection it replaces it', () => {
  const s = riff(3)
  const clip = copySelection(s, cur(0, 0))
  const a = pasteEdits(s, cur(1), clip, 'P1')!
  const s1 = apply(s, a.edits)
  expect(frets(s1)).toEqual([0, 1, 0, 2])
  expect(a.cursor).toMatchObject({ ref: 2, beat: 0 })
  const b = pasteEdits(s1, cur(3, 2), copySelection(s1, cur(1, 1)), 'P2')!
  expect(frets(apply(s1, b.edits))).toEqual([0, 1, 1])
  expect(b.cursor.ref).toBe(2)
  expect(pasteEdits(s, cur(0), [], 'P3')).toBeNull()
  // a two-bar clip leaves the cursor on its last bar
  expect(pasteEdits(s, cur(0), copySelection(s, cur(1, 0)), 'P4')!.cursor.ref).toBe(2)
})

test('makeSectionEdits: null across placements or for the whole section; splits otherwise and moves the cursor', () => {
  let s = riff(3)
  expect(makeSectionEdits(s, cur(2, 0), { newSectionId: 'G', restSectionId: 'R' }, 'X')).toBeNull()
  const r = makeSectionEdits(s, cur(2, 1), { newSectionId: 'G', restSectionId: 'R' }, 'X')!
  const after = apply(s, r.edits)
  expect(after.sections.map(x => x.name)).toEqual(['Riff 1', 'X'])
  expect(r.cursor).toMatchObject({ ref: 1, beat: 0 })
  expect(r.cursor.anchor).toBeUndefined()
  s = applyEdit(s, { type: 'addSection', sectionId: 'V', name: 'Verse', measureId: 'V1', placementId: 'PV', at: 1 })
  expect(makeSectionEdits(s, cur(3, 2), { newSectionId: 'G', restSectionId: 'R' }, 'X')).toBeNull()
})

test('nextSectionName skips names in use', () => {
  let s = createScore()
  expect(nextSectionName(s)).toBe('Section 2')
  s = applyEdit(s, { type: 'renameSection', sectionId: s.sections[0]!.id, name: 'Section 2' })
  expect(nextSectionName(s)).toBe('Section 3')
})

test('copySelection pins the meter a bar was written in on the first copied bar', () => {
  let s = riff(3)
  s = applyEdit(s, { type: 'setTimeSignature', measureId: 'A1', timeSignature: { num: 7, den: 8 } })
  expect(copySelection(s, cur(2, 2))[0]!.timeSignature).toEqual({ num: 7, den: 8 })
})
