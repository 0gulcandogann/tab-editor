import { ImportError, addTo, toScore, type ImportedBar, type ImportedSong } from '../../src/import/song'

const bar = (fret: number, o: Partial<ImportedBar> = {}): ImportedBar =>
  ({ time: { num: 4, den: 4 }, beats: [{ duration: { value: 1, dots: 0 }, rest: false, notes: [{ string: 0, fret }] }], ...o })
const song = (bars: ImportedBar[]): ImportedSong => ({ title: 'T', artist: 'A', keySignature: 0, hints: [], tracks: [{ name: 'Guitar', tuning: [64, 59, 55, 50, 45, 40], capo: 0, drums: false, bars, leftOut: new Set() }] })
/** the frets in the order they are played */
function heard(bars: ImportedBar[]) {
  const { score } = toScore(song(bars), 0)
  return score.songOrder.flatMap(p => Array.from({ length: p.repeat }, () => score.sections.find(s => s.id === p.sectionId)!.measureIds).flat())
    .map(id => score.measures.find(m => m.id === id)!.voices[0]!.beats[0]!.notes[0]!.fret).join(' ')
}
const parts = (bars: ImportedBar[]) => { const { score } = toScore(song(bars), 0); return score.songOrder.map(p => `${score.sections.find(s => s.id === p.sectionId)!.name}x${p.repeat}`) }

test('bars without signs are one part; markers start new ones with their names', () => {
  expect(parts([bar(1), bar(2)])).toEqual(['Part 1x1'])
  expect(parts([bar(1, { marker: 'Intro' }), bar(2), bar(3, { marker: 'Verse' }), bar(4, { marker: 'Intro' })])).toEqual(['Introx1', 'Versex1', 'Intro 2x1'])
})
test('a repeated part is one section played more than once', () => {
  expect(parts([bar(1), bar(2, { repeatStart: true }), bar(3, { repeatEnd: 3 }), bar(4)])).toEqual(['Part 1x1', 'Part 2x3', 'Part 3x1'])
  expect(heard([bar(1), bar(2, { repeatStart: true }), bar(3, { repeatEnd: 3 }), bar(4)])).toBe('1 2 3 2 3 2 3 4')
})
test('without a start sign a repeat goes back to the end of the one before, or the beginning', () => {
  expect(heard([bar(1), bar(2, { repeatEnd: 2 }), bar(3), bar(4, { repeatEnd: 2 }), bar(5)])).toBe('1 2 1 2 3 4 3 4 5')
})
test('a repeat over several named parts plays them in turn', () => {
  expect(heard([bar(1, { marker: 'A', repeatStart: true }), bar(2, { marker: 'B', repeatEnd: 2 }), bar(3)])).toBe('1 2 1 2 3')
})
test('different endings are played in their rounds', () => {
  expect(heard([bar(1, { repeatStart: true }), bar(2, { endings: [1], repeatEnd: 2 }), bar(3, { endings: [2] }), bar(4)])).toBe('1 2 1 3 4')
  expect(heard([bar(1, { repeatStart: true }), bar(2, { endings: [1, 2], repeatEnd: 3 }), bar(3, { endings: [3] }), bar(4)])).toBe('1 2 1 2 1 3 4')
  expect(heard([bar(1, { repeatStart: true }), bar(2, { endings: [1], repeatEnd: 2 }), bar(3, { endings: [2], repeatEnd: 2 }), bar(4)])).toBe('1 2 1 3 4')
})
test('endings have short names of their own', () => {
  expect(parts([bar(1, { marker: 'Intro', repeatStart: true }), bar(2, { endings: [1], repeatEnd: 2 }), bar(3, { endings: [2] }), bar(4)])).toEqual(['Introx1', 'Ending 1x1', 'Introx1', 'Ending 2x1', 'Intro 2x1'])
})
test('signs that make no sense lose no bar and never hang', () => {
  expect(heard([bar(1, { endings: [5] }), bar(2, { repeatStart: true }), bar(3)]).split(' ').sort()).toEqual(['1', '2', '3'])
  expect(heard([bar(1, { repeatEnd: 9999 })]).split(' ')).toHaveLength(16)
  expect(heard([bar(1, { repeatStart: true }), bar(2, { repeatStart: true }), bar(3, { repeatEnd: 2 }), bar(4, { repeatEnd: 2 })])).toBe('1 2 3 2 3 4 4')
})
test('the time signature is there where it changes, also after a jump back', () => {
  const three = { time: { num: 3, den: 4 } }
  const { score } = toScore(song([bar(1, { marker: 'A', repeatStart: true }), bar(2, three), bar(3, { ...three, marker: 'B', repeatEnd: 2 }), bar(4, three)]), 0)
  expect(score.measures.map(m => m.timeSignature?.num ?? '-')).toEqual([4, 3, 3, 3])
})
test('an empty bar gets a rest, no bars is an error, and what was left out is said', () => {
  const s = song([{ ...bar(1), beats: [] }])
  s.tracks[0]!.leftOut.add('grace notes'); s.hints.push('Guess.')
  const r = toScore(s, 0)
  expect(r.score.measures[0]!.voices[0]!.beats[0]!.rest).toBe(true)
  expect(r.notes).toEqual(['Guess.', 'Left out: grace notes.'])
  expect(() => toScore(song([]), 0)).toThrow(ImportError)
})
test('added to a song it goes after the part under the cursor, with names of its own', () => {
  const a = toScore(song([bar(1, { marker: 'Intro' }), bar(2, { marker: 'Verse' })]), 0).score, b = toScore(song([bar(7, { marker: 'Intro' }), bar(8)]), 0).score
  const both = addTo(a, b, a.songOrder[0]!.id), names = both.songOrder.map(p => both.sections.find(s => s.id === p.sectionId)!.name)
  expect(names).toEqual(['Intro', 'Intro (2)', 'Verse'])
  expect(addTo(a, b, null).songOrder.at(-1)!.sectionId).toBe(b.sections[0]!.id)
  expect(both.meta).toEqual(a.meta)
  const bass = { ...b, tuning: [43, 38, 33, 28] }
  expect(() => addTo(a, bass, null)).toThrow('It has 4 strings; the open song has 6.')
})
test('an ending lasts until its repeat closes, though only its first bar has the sign', () => {
  expect(heard([bar(1, { repeatStart: true }), bar(2, { endings: [1] }), bar(3, { repeatEnd: 2 }), bar(4, { endings: [2] }), bar(5)])).toBe('1 2 3 1 4 5')
  expect(parts([bar(1, { repeatStart: true }), bar(2, { endings: [1] }), bar(3, { repeatEnd: 2 }), bar(4, { endings: [2] }), bar(5)])[1]).toBe('Ending 1x1')
  // two endings before one closing bar, which belongs to every round
  expect(heard([bar(1, { repeatStart: true }), bar(2, { endings: [1, 3] }), bar(3, { endings: [2] }), bar(4, { repeatEnd: 4 }), bar(5)])).toBe('1 2 4 1 3 4 1 2 4 1 4 5')
  // the first of them two bars long
  expect(heard([bar(1, { repeatStart: true }), bar(2, { endings: [1] }), bar(3), bar(4, { endings: [2], repeatEnd: 2 }), bar(5)])).toBe('1 2 3 1 4 5')
})
test('bars of the open song keep their meter when a part in another one is put before them', () => {
  const a = toScore(song([bar(1, { marker: 'A' }), bar(2, { marker: 'B' })]), 0).score, b = toScore(song([bar(7, { time: { num: 6, den: 8 } })]), 0).score
  const old = { ...a, measures: a.measures.map((m, i) => { if (!i) return m; const rest = { ...m }; delete rest.timeSignature; return rest }) }
  const both = addTo(old, b, old.songOrder[0]!.id)
  expect(both.measures.find(m => m.id === a.measures[1]!.id)!.timeSignature).toEqual({ num: 4, den: 4 })
  expect(old.measures[1]!.timeSignature).toBeUndefined()
})
