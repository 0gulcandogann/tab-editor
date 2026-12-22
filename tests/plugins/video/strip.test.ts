import type { Kept } from '../../../src/plugins/tabFromImage/video/detect'
import { toFewStrips, toStrips } from '../../../src/plugins/tabFromImage/video/strip'

const k = (t: number, how: Kept['how'], shift = 0, o: Partial<Kept> = {}): Kept => ({ t, how, shift, rows: null, sameAs: null, ...o })
/** a window moving `speed` widths a second for `n` frames kept 3 s apart */
const run = (n: number, o: Partial<Kept> = {}) => Array.from({ length: n }, (_, i) => k(i * 3, i ? 'scroll' : 'start', i ? 0.3 : 0, { track: i < n - 1 ? [{ t: i * 3 + 1, at: 0.1 }, { t: i * 3 + 2, at: 0.2 }] : [], ...o }))
const o = { wide: 2, fixed: [], rows: null }

test('frames that do not scroll stay as they are', () => {
  const kept = [k(0, 'start'), k(4, 'page'), k(8, 'line', 0, { rows: { top: 0, bottom: 0.5 } })]
  expect(toStrips(kept, o)).toEqual(kept)
})

test('the pictures together show the whole strip, without a gap, each from the right place', () => {
  const kept = run(16) // 45 s, 4.5 widths of scrolling, 5.5 widths of tab
  const out = toStrips(kept, o)
  expect(out.length).toBeLessThanOrEqual(4)
  expect(out.map(x => x.how)).toEqual(['start', ...out.slice(1).map(() => 'scroll')])
  let left = 0
  for (const [i, x] of out.entries()) {
    left += i ? x.shift * x.strip!.width : 0
    let end = 0
    for (const s of x.strip!.slices) {
      expect(s.x).toBeCloseTo(end, 5)
      expect(s.from).toBeGreaterThanOrEqual(-1e-9); expect(s.to).toBeLessThanOrEqual(1 + 1e-9)
      expect(s.x + left - s.from, 'the moment shows this place').toBeCloseTo(s.t / 10, 5)
      end = s.x + s.to - s.from
    }
    expect(end).toBeCloseTo(x.strip!.width, 5)
  }
  expect(left + out[out.length - 1]!.strip!.width).toBeCloseTo(5.5, 5)
  expect(out[out.length - 1]!.strip!.until).toBe(45)
})

test('neighbouring pictures share enough for a wide bar', () => {
  const out = toStrips(run(16), o)
  for (const x of out.slice(1)) expect((1 - x.shift) * x.strip!.width).toBeGreaterThanOrEqual(0.6 - 1e-6)
})

test('a short scroll becomes one picture', () => {
  const out = toStrips(run(3), o)
  expect(out).toHaveLength(1)
  expect(out[0]!.strip!.width).toBeCloseTo(1.6, 5)
})

test('slices keep away from a playhead', () => {
  const out = toStrips(run(16), { ...o, fixed: [0.6] })
  const inner = out.flatMap(x => x.strip!.slices).filter(s => s.to < 0.99 && s.from > 0.01)
  expect(inner.length).toBeGreaterThan(5)
  for (const s of inner) expect(s.from > 0.6 || s.to < 0.6).toBe(true)
})

test('a strip seen before is marked, one that goes on is not', () => {
  const again = run(6).map((x, i) => ({ ...x, t: x.t + 30, how: i ? x.how : 'page' as const, sameAs: x.t }))
  expect(toStrips([...run(6), ...again], o).map(x => x.sameAs === null)).toEqual([true, true, false, false])
})

test('a long tab gets smaller numbers rather than more pictures than can be read', () => {
  const short = toFewStrips(run(6), { fixed: [], rows: null }, [1.25, 2], 20), long = toFewStrips(run(80), { fixed: [], rows: null }, [1.25, 2], 20)
  expect(short[0]!.strip!.width).toBe(1.25)
  expect(long[0]!.strip!.width).toBe(2)
  expect(long.length).toBeLessThan(toStrips(run(80), { ...o, wide: 1.25 }).length)
})
