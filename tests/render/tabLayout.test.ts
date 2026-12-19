import { layoutTab, TAB } from '../../src/render/tabLayout'
import { scoreWith } from './helpers'

test('constants', () => {
  expect(TAB).toEqual({ stringGap: 15, beatWidth: 30, measurePad: 14, systemGap: 40, clefWidth: 60, topPad: 30 })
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
