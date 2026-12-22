import { createDetector, type Gray, type Kept } from '../../../src/plugins/tabFromImage/video/detect'
import { gray, strip } from './synth'

/** Samples twice a second, as the app does. */
function run(seconds: number, at: (t: number) => Gray): Kept[] {
  const d = createDetector()
  for (let t = 0; t <= seconds; t += 0.5) d.push(t, at(t))
  return d.finish()
}
const pageOf = (seed: number) => gray([{ px: strip(seed), x: 20, y: 40 }])

test('a still page gives one frame', () => {
  const kept = run(6, () => pageOf(1))
  expect(kept).toHaveLength(1)
  expect(kept[0]).toMatchObject({ how: 'start', shift: 0, rows: null, sameAs: null })
})

test('three pages give three frames, each sampled after the fade has ended', () => {
  const pages = [1, 2, 3].map(pageOf)
  const kept = run(12, t => {
    const i = Math.min(2, Math.floor(t / 4)), into = t - i * 4
    return i > 0 && into < 1 ? gray([{ px: strip(i + 1), x: 20, y: 40 }], { mix: { with: pages[i - 1]!, f: 1 - into } }) : pages[i]!
  })
  expect(kept.map(k => k.how)).toEqual(['start', 'page', 'page'])
  expect(kept[1]!.t).toBeGreaterThanOrEqual(5)
  expect(kept[2]!.t).toBeGreaterThanOrEqual(9)
})

test('a moving playhead or highlighted column gives no extra frame', () => {
  expect(run(8, t => gray([{ px: strip(1), x: 20, y: 40 }], { bar: 25 + Math.round(t * 30) }))).toHaveLength(1)
})

test('tab that fills in gives one frame, the fullest', () => {
  const kept = run(9, t => gray([{ px: strip(1), x: 20, y: 40, upto: Math.min(280, 20 + t * 40) }]))
  expect(kept).toHaveLength(1)
  expect(kept[0]!.t).toBeGreaterThanOrEqual(6)
})

test('fret numbers that interrupt their string line still count as filling in', () => {
  const kept = run(12, t => {
    const px = strip(1).map(r => [...r])
    const shown = Math.min(17, Math.floor(t * 2) + 1)
    for (let n = 0; n < 17; n++) {
      const x = 8 + n * 16, line = 4 + (n * 7 % 6) * 10
      for (let y = 0; y < 60; y++) if ((y - 4) % 10) for (let i = -8; i < 8; i++) if (px[y]![x + i] !== undefined) px[y]![x + i] = false
      if (n < shown) for (let i = -4; i < 6; i++) px[line]![x + i] = false
      if (n < shown) for (const [i, j] of [[0, -3], [1, -3], [2, -3], [2, -2], [1, -1], [1, 1], [0, 2], [0, 3]] as const) if (px[line + j]) px[line + j]![x + i] = true
    }
    return gray([{ px, x: 20, y: 40 }])
  })
  expect(kept).toHaveLength(1)
  expect(kept[0]!.t).toBeGreaterThanOrEqual(8)
})

test('scrolling gives overlapping frames whose shifts add up to the real distance', () => {
  const long = strip(5, 1200)
  const x = (t: number) => 20 - Math.round(Math.min(880, Math.max(0, t - 1) * 60))
  const kept = run(17, t => gray([{ px: long, x: x(t), y: 40 }]))
  expect(kept[0]!.how).toBe('start')
  expect(kept.slice(1).every(k => k.how === 'scroll' && k.shift > 0 && k.shift <= 0.6)).toBe(true)
  const total = kept.reduce((a, k) => a + k.shift, 0) * 320
  expect(Math.abs(total - 880)).toBeLessThan(12)
  expect(kept.length).toBeLessThanOrEqual(9)
})

test('a two-line display gives a line frame with only the changed rows', () => {
  const two = (a: number, b: number) => gray([{ px: strip(a), x: 20, y: 15 }, { px: strip(b), x: 20, y: 100 }])
  const kept = run(12, t => (t < 4 ? two(1, 2) : t < 8 ? two(3, 2) : two(3, 4)))
  expect(kept.map(k => k.how)).toEqual(['start', 'line', 'line'])
  expect(kept[1]!.rows!.top).toBeLessThanOrEqual(16 / 180)
  expect(kept[1]!.rows!.bottom).toBeGreaterThanOrEqual(68 / 180)
  expect(kept[1]!.rows!.bottom).toBeLessThanOrEqual(100 / 180)
  expect(kept[2]!.rows!.top).toBeGreaterThanOrEqual(75 / 180)
})

test('pages A B A B give A and B plus two frames with sameAs set', () => {
  const kept = run(16, t => pageOf(Math.floor(t / 4) % 2 ? 2 : 1))
  expect(kept).toHaveLength(4)
  expect(kept.map(k => k.sameAs === null)).toEqual([true, true, false, false])
  expect(kept[2]!.sameAs).toBe(kept[0]!.t)
  expect(kept[3]!.sameAs).toBe(kept[1]!.t)
})

test('a moving background under still tab gives one frame', () => {
  const kept = run(8, t => gray([{ px: strip(1), x: 20, y: 20 }], { paper: (x, y) => ((x - 160 - 80 * Math.sin(t * 2)) ** 2 + (y - 140) ** 2 < 1600 ? 150 : 60) }))
  expect(kept).toHaveLength(1)
})

test('white tab on a dark background works the same way', () => {
  const dark = (seed: number): Gray => { const g = pageOf(seed); return { ...g, data: g.data.map(v => 255 - v) } }
  expect(run(8, t => dark(t < 4 ? 1 : 2)).map(k => k.how)).toEqual(['start', 'page'])
})

test('nothing sampled gives nothing', () => { expect(createDetector().finish()).toEqual([]) })
