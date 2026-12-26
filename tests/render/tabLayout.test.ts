import { beatWidth, layoutTab, TAB, TECH_BAND, tabTop } from '../../src/render/tabLayout'
import type { Beat, Score } from '../../src/core/model'
import { scoreWith } from './helpers'

test('constants', () => {
  expect(TAB).toEqual({ stringGap: 15, beatWidth: 30, measurePad: 14, systemGap: 24, clefWidth: 60 })
})

test('measures wrap into a second system when width is too small', () => {
  const layout = layoutTab(scoreWith(6, 8), 700)
  expect(layout.systems.length).toBeGreaterThan(1)
  expect(layout.systems.map(s => s.first)).toEqual(layout.systems.map((_, i) => i === 0))
  expect(layout.systems.flatMap(s => s.measures.map(m => m.ref))).toEqual([0, 1, 2, 3, 4, 5])
  for (const sys of layout.systems) {
    const last = sys.measures[sys.measures.length - 1]!
    expect(last.x + last.width).toBeLessThanOrEqual(700)
  }
  expect(layout.systems[1]!.y).toBeGreaterThan(layout.systems[0]!.y)
})

test('a wide window keeps everything on one system', () => {
  expect(layoutTab(scoreWith(2, 4), 2000).systems).toHaveLength(1)
})

test('time signature space only on first measure and on changes', () => {
  const s = scoreWith(3, 4)
  s.measures[2]!.timeSignature = { num: 7, den: 8 }
  const ms = layoutTab(s, 3000).systems[0]!.measures
  expect(ms.map(m => m.showTimeSig)).toEqual([true, false, true])
  const plain = 2 * TAB.measurePad + 4 * TAB.beatWidth
  expect(ms[0]!.width).toBe(plain + 28)
  expect(ms[1]!.width).toBe(plain)
  // repeating the same signature is not a change
  s.measures[2]!.timeSignature = { num: 4, den: 4 }
  expect(layoutTab(s, 3000).systems[0]!.measures[2]!.showTimeSig).toBe(false)
})

test('beat boxes are in order and fill is reported', () => {
  const sys = layoutTab(scoreWith(1, 8), 2000).systems[0]!
  expect(sys.beats).toHaveLength(8)
  expect(sys.beats.map(b => b.beat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  expect(sys.measures[0]!.fill).toBe('full')
  expect(layoutTab(scoreWith(1, 3), 2000).systems[0]!.measures[0]!.fill).toBe('under')
})

const beatWith = (notes: Beat['notes']): Beat => ({ id: 'b', rest: false, duration: { value: 8, dots: 0 }, notes })

test('a plain beat is 30 wide, a bent / sliding / hammered beat 44, bend-and-release or pre-bend 52', () => {
  expect(beatWidth(beatWith([{ string: 0, fret: 5 }]))).toBe(30)
  expect(beatWidth(beatWith([{ string: 0, fret: 5, bend: { semitones: 2 } }]))).toBe(44)
  expect(beatWidth(beatWith([{ string: 0, fret: 5, slide: 'to-next' }]))).toBe(44)
  expect(beatWidth(beatWith([{ string: 0, fret: 5, hammerPull: true }]))).toBe(44)
  expect(beatWidth(beatWith([{ string: 0, fret: 5, bend: { semitones: 2, release: true } }]))).toBe(52)
  expect(beatWidth(beatWith([{ string: 0, fret: 5, bend: { semitones: 1, pre: true } }]))).toBe(52)
})

test('a measure is as wide as the sum of its beats, so a bend can push a measure to the next system', () => {
  const s = scoreWith(2, 4)
  const plain = layoutTab(s, 3000).systems[0]!.measures[1]!.width
  s.measures[1]!.voices[0]!.beats[0] = beatWith([{ string: 0, fret: 7, bend: { semitones: 2 } }])
  const sys = layoutTab(s, 3000).systems[0]!
  expect(sys.measures[1]!.width).toBe(plain + 14)
  const box = sys.beats.find(b => b.ref === 1 && b.beat === 0)!
  expect(box.width).toBe(44)
  const next = sys.beats.find(b => b.ref === 1 && b.beat === 1)!
  expect(next.x - box.x).toBe(44 / 2 + 30 / 2)
  // a width where the plain song fits on one line but the wider one does not
  const both = layoutTab(scoreWith(2, 4), 1000).systems[0]!
  const edge = both.measures[1]!.x + both.measures[1]!.width + 7
  expect(layoutTab(s, edge).systems).toHaveLength(2)
})

const first = (s: Score) => layoutTab(s, 2000).systems[0]!

test('a longer note stands wider, but not in proportion', () => {
  const of = (value: Beat['duration']['value'], dots: 0 | 1 = 0) => beatWidth({ ...beatWith([{ string: 0, fret: 5 }]), duration: { value, dots } })
  const all = ([64, 32, 16, 8, 4, 2, 1] as const).map(v => of(v))
  expect([...all].sort((a, b) => a - b)).toEqual(all)
  expect(of(1)).toBeLessThan(3 * of(16))
  expect(of(4, 1)).toBeGreaterThan(of(4))
})

test('every line but the last reaches the right edge; the last stays as it is typed', () => {
  const layout = layoutTab(scoreWith(7, 8), 800), end = (i: number) => { const m = layout.systems[i]!.measures.at(-1)!; return m.x + m.width }
  expect(layout.systems.length).toBeGreaterThan(2)
  for (let i = 0; i < layout.systems.length - 1; i++) expect(end(i)).toBeCloseTo(798, 5)
  expect(end(layout.systems.length - 1)).toBeLessThan(700)
  // beats and bars stay in one piece
  for (const sys of layout.systems) for (const m of sys.measures) for (const b of sys.beats.filter(b => b.ref === m.ref)) { expect(b.x - b.width / 2).toBeGreaterThanOrEqual(m.x); expect(b.x + b.width / 2).toBeLessThanOrEqual(m.x + m.width) }
})

test('a line that would have to be stretched too far is left as it is', () => {
  const s = scoreWith(3, 1), many = scoreWith(1, 24)
  s.measures[1]!.voices[0]!.beats = many.measures[0]!.voices[0]!.beats
  const layout = layoutTab(s, 800), line = layout.systems[0]!
  expect(line.measures).toHaveLength(1)
  expect(line.beats[0]!.width).toBeLessThanOrEqual(30 * 1.9)
})

test('a line has the height its marks and notes need, and ordinary notes change nothing', () => {
  const s = scoreWith(1, 4), empty = first(s), beats = s.measures[0]!.voices[0]!.beats
  const put = (notes: Beat['notes'], extra: Partial<Beat> = {}) => { beats[0] = { ...beatWith(notes), ...extra }; return first(s) }
  expect(put([{ string: 5, fret: 0 }]).height).toBe(empty.height)
  expect(put([{ string: 0, fret: 12 }]).height).toBe(empty.height)
  const pm = put([{ string: 5, fret: 0 }], { palmMute: true }), bend = put([{ string: 1, fret: 7, bend: { semitones: 2 } }])
  expect(pm.band).toBeGreaterThan(empty.band)
  expect(bend.band).toBe(TECH_BAND)
  expect(tabTop(bend) - bend.y).toBeGreaterThan(tabTop(pm) - pm.y)
  expect(put([{ string: 0, fret: 24 }]).above).toBeGreaterThan(empty.above)
  s.tuning = [64, 59, 55, 50, 45, 40, 35, 28]
  expect(put([{ string: 7, fret: 0 }]).below).toBeGreaterThan(empty.below)
})
