import { applyEdit, type Edit } from '../../src/core/edits'
import { createScore, type Beat, type DurationValue, type Score } from '../../src/core/model'
import { readingOrder } from '../../src/core/order'
import { beatRange, clearBeats, copyBeats, moveBeats, noteToString, pasteBeats, removeBeats, restsFor, setFret, targets, toolEdits } from '../../src/editor/beats'
import { durationTicks } from '../../src/core/duration'
import { handleKey, initialCursor, type Cursor } from '../../src/editor/keymap'

/** Bars written as "5/8 r/4 7+7/4": frets on strings 1, 2, …, then the length. */
const beat = (t: string): Beat => {
  const [what, v] = t.split('/') as [string, string]
  return { id: Math.random().toString(36), duration: { value: parseInt(v) as DurationValue, dots: v.includes('.') ? 1 : 0, ...(v.includes('t') ? { tuplet: { n: 3, of: 2 } } : {}) }, rest: what === 'r', notes: what === 'r' ? [] : what!.split('+').map((f, string) => ({ string, fret: Number(f) })) }
}
const run = (s: Score, edits: Edit[]) => edits.reduce(applyEdit, s)
function song(...bars: string[]): Score {
  let s = createScore()
  bars.slice(1).forEach((_, i) => { s = applyEdit(s, { type: 'addMeasure', sectionId: s.sections[0]!.id, at: i + 1 }) })
  return run(s, bars.map((b, i) => ({ type: 'setBeats', measureId: readingOrder(s)[i]!.measureId, beats: b.split(' ').map(beat) })))
}
const show = (s: Score) => readingOrder(s).map(r => s.measures.find(m => m.id === r.measureId)!.voices[0]!.beats.map(b => `${b.rest ? 'r' : b.notes.map(n => n.fret).join('+')}/${b.duration.value}${b.duration.dots ? '.' : ''}${b.duration.tuplet ? 't' : ''}`).join(' '))
const at = (ref: number, beat: number, more: Partial<Cursor> = {}): Cursor => ({ ...initialCursor(), ref, beat, ...more })
const paste = (s: Score, c: Cursor, clip: string, after = false) => { const r = pasteBeats(s, c, clip.split(' ').map(beat), after)!; return { bars: show(run(s, r.edits)), at: [r.cursor.ref, r.cursor.beat], first: r.first } }

test('one chord is copied and pasted over another, and the rest of the bar stays', () => {
  const s = song('2+2+0/4 5/4 7/4 9/4')
  const clip = copyBeats(s, at(0, 0))
  expect(clip).toHaveLength(1)
  const r = pasteBeats(s, at(0, 2), clip)!, after = run(s, r.edits)
  expect(show(after)).toEqual(['2+2+0/4 5/4 2+2+0/4 9/4'])
  expect(r.cursor).toMatchObject({ ref: 0, beat: 2 })
  const ids = after.measures[0]!.voices[0]!.beats.map(b => b.id)
  expect(new Set(ids).size).toBe(4)
})
test('pasted beats take their time from what they cover', () => {
  expect(paste(song('1/4 2/4 3/4 4/4'), at(0, 1), '9/2').bars).toEqual(['1/4 9/2 4/4'])
  expect(paste(song('1/4 2/4 3/4 4/4'), at(0, 1), '9/8').bars).toEqual(['1/4 9/8 r/8 3/4 4/4'])
  expect(paste(song('1/8 2/8 3/4 4/2'), at(0, 0), '9/4.').bars).toEqual(['9/4. r/8 4/2'])
  expect(paste(song('1/4 2/4 3/2'), at(0, 0), '9/8t').bars[0]).toMatch(/^9\/8t r\/4t 2\/4 3\/2$/)
})
test('an open bar just goes on: its last rest is used up', () => {
  expect(paste(song('r/4'), at(0, 0), '5/8').bars).toEqual(['5/8'])
  expect(paste(song('1/4'), at(0, 0), '5/4', true).bars).toEqual(['1/4 5/4'])
})
test('a long paste runs into the next bar, and past the end adds one', () => {
  const r = paste(song('1/4 2/4 3/4 4/4', '5/2 6/2'), at(0, 3), '7/4 8/4 9/4')
  expect(r.bars).toEqual(['1/4 2/4 3/4 7/4', '8/4 9/4 6/2']); expect(r.at).toEqual([1, 1]); expect(r.first).toEqual({ ref: 0, beat: 3 })
  const e = paste(song('1/4 2/4 3/4 4/4'), at(0, 3), '7/4 8/4', true)
  expect(e.bars).toEqual(['1/4 2/4 3/4 4/4', '7/4 8/4']); expect(e.at).toEqual([1, 1]); expect(e.first).toEqual({ ref: 1, beat: 0 })
  const long = paste(song('1/1'), at(0, 0), Array(9).fill('5/4').join(' '))
  expect(long.bars.map(b => b.split(' ').length)).toEqual([4, 4, 1])
})
test('a bar that is played twice is written once', () => {
  let s = song('1/4 2/4 3/4 4/4')
  s = applyEdit(s, { type: 'placeSection', sectionId: s.sections[0]!.id, placementId: 'again', at: 1 })
  const r = paste(s, at(0, 3), '7/4 8/4')
  expect(r.bars[0]).toBe('1/4 2/4 3/4 7/4 8/4'); expect(r.bars[1]).toBe(r.bars[0])
})
test('notes on strings that this song does not have are left out', () => {
  let s = song('1/4')
  s = { ...s, tuning: s.tuning.slice(0, 1) }
  expect(paste(s, at(0, 0), '7+8+9/4').bars).toEqual(['7/4'])
})
test('selected beats: across bars, in either direction, each once', () => {
  const s = song('1/4 2/4 3/4 4/4', '5/4 6/4')
  for (const c of [at(1, 0, { from: { ref: 0, beat: 2 } }), at(0, 2, { from: { ref: 1, beat: 0 } })]) {
    expect(targets(s, c).map(p => [p.ref, p.beat])).toEqual([[0, 2], [0, 3], [1, 0]])
    expect(show(run(s, clearBeats(s, c)))).toEqual(['1/4 2/4 r/4 r/4', 'r/4 6/4'])
  }
  expect(beatRange(at(0, 1, { from: { ref: 0, beat: 1 } }))).toBeNull()
  const r = removeBeats(s, at(0, 2, { from: { ref: 0, beat: 1 } }))
  expect(show(run(s, r.edits))[0]).toBe('1/4 4/4'); expect(r.cursor).toMatchObject({ ref: 0, beat: 0 })
})
test('moving leaves rests behind, copying leaves the beats; both stay selected', () => {
  const s = song('1/4 2/4 3/4 4/4'), sel = at(0, 1, { from: { ref: 0, beat: 0 } })
  const m = moveBeats(s, sel, { ref: 0, beat: 2 }, false)!, c = moveBeats(s, sel, { ref: 0, beat: 2 }, true)!
  expect(show(run(s, m.edits))).toEqual(['r/4 r/4 1/4 2/4']); expect(show(run(s, c.edits))).toEqual(['1/4 2/4 1/4 2/4'])
  expect(m.cursor).toMatchObject({ ref: 0, beat: 3, from: { ref: 0, beat: 2 } })
  expect(moveBeats(s, sel, { ref: 0, beat: 1 }, false)).toBeNull()
})
test('a note goes to another string with its fret, or with its sound; two notes change places', () => {
  const s = song('5/4'), to1 = noteToString(s, at(0, 0), 1, false)!, same = noteToString(s, at(0, 0), 1, true)!
  expect(run(s, to1.edits).measures[0]!.voices[0]!.beats[0]!.notes).toEqual([{ string: 1, fret: 5 }]); expect(to1.cursor.string).toBe(1)
  expect(run(s, same.edits).measures[0]!.voices[0]!.beats[0]!.notes).toEqual([{ string: 1, fret: 10 }])
  const two = song('3+8/4')
  expect(show(run(two, noteToString(two, at(0, 0), 1, false)!.edits))).toEqual(['8+3/4'])
  expect(noteToString(song('24/4'), at(0, 0), 5, true)).toBeNull(); expect(noteToString(s, at(0, 0, { string: 3 }), 1, false)).toBeNull()
})
test('a new fret keeps the techniques of the note', () => {
  let s = song('5/4'); s = applyEdit(s, { type: 'toggleNoteFlag', measureId: s.measures[0]!.id, beat: 0, string: 0, flag: 'vibrato' })
  expect(run(s, setFret(s, at(0, 0), 12)).measures[0]!.voices[0]!.beats[0]!.notes).toEqual([{ string: 0, fret: 12, vibrato: true }])
  expect(show(run(s, setFret(s, at(0, 0, { string: 2 }), 7)))).toEqual(['5+7/4']); expect(setFret(s, at(0, 0), 99)).toEqual([])
})
test('a tool works on all selected beats: on for all, then off for all', () => {
  const s = song('1/4 r/4 3/4 4/4'), c = at(0, 2, { from: { ref: 0, beat: 0 } })
  const once = run(s, toolEdits(s, c, 'p')!), pm = (x: Score) => x.measures[0]!.voices[0]!.beats.map(b => !!b.palmMute)
  expect(pm(once)).toEqual([true, false, true, false]); expect(pm(run(once, toolEdits(once, c, 'p')!))).toEqual([false, false, false, false])
  expect(show(run(s, toolEdits(s, c, '-')!))).toEqual(['1/8 r/8 3/8 4/4']); expect(toolEdits(s, c, '5')).toBeNull()
  // from the keyboard, and with whole bars selected
  const k = (key: string, cur: Cursor, more = {}) => handleKey(s, cur, null, { key, ctrl: false, shift: false, alt: false, time: 0, ...more })
  expect(k('v', c).cursor.from).toEqual({ ref: 0, beat: 0 }); expect(k('Escape', c).cursor.from).toBeUndefined()
  expect(show(run(s, k('r', at(0, 0, { anchor: 0 })).edits))).toEqual(['r/4 r/4 r/4 r/4'])
  expect(k('ArrowRight', at(0, 3), { ctrl: true, shift: true }).cursor).toMatchObject({ ref: 0, beat: 3 })
  expect(k('ArrowLeft', at(0, 3), { ctrl: true, shift: true }).cursor).toMatchObject({ beat: 2, from: { ref: 0, beat: 3 } })
  // a digit is for the one place under the cursor
  expect(k('7', c).cursor.from).toBeUndefined()
})
test('rests fill any time that note lengths can give', () => {
  for (const t of [480, 960, 1440, 3360, 320, 640, 60]) expect(restsFor(t).reduce((a, b) => a + durationTicks(b.duration), 0)).toBeCloseTo(t)
})
