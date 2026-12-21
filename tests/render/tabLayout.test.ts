import { beatWidth, layoutTab, TAB, TECH_BAND, tabTop } from '../../src/render/tabLayout'
import { NOTATION_BLOCK } from '../../src/notation/geometry'
import type { Beat } from '../../src/core/model'
import { scoreWith } from './helpers'

test('constants', () => {
  expect(TAB).toEqual({ stringGap: 15, beatWidth: 30, measurePad: 14, systemGap: 40, clefWidth: 60, topPad: 80 })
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

test('the tab staff starts TECH_BAND below the notation block', () => {
  const sys = layoutTab(scoreWith(1, 4), 2000).systems[0]!
  expect(TECH_BAND).toBe(80)
  expect(tabTop(sys)).toBe(sys.y + NOTATION_BLOCK + TECH_BAND)
})
