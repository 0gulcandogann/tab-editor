import { createDetector, type Gray, type Kept } from '../../../src/plugins/tabFromImage/video/detect'
import { gray, notes, strip } from './synth'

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
  expect(kept.length).toBeLessThanOrEqual(11)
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

const sheet = (list: [number, number, number][]) => gray([{ px: notes(list), x: 20, y: 40 }])
test('pages with only a few notes are all kept, and none is called the same as another', () => {
  for (const cols of [[0, 4, 8, 12], [1, 6, 11], [2, 9]]) {
    const pages = [0, 1, 2, 3].map(p => sheet(cols.map((c, i) => [c, [0, 3, 1, 5, 2, 4, 3, 0, 5, 1, 4, 2, 5, 0, 2, 3][p * 4 + i]!, p])))
    const kept = run(15.5, t => pages[Math.floor(t / 4)]!)
    expect(kept.map(k => [k.how, k.sameAs]), `${cols.length} notes`).toEqual([['start', null], ['page', null], ['page', null], ['page', null]])
    expect(kept[0]!.t).toBeLessThan(4)
  }
})

test('a playhead over a sparse page still gives one frame', () => {
  const px = notes([[0, 1, 0], [4, 2, 1], [8, 3, 2], [12, 4, 3]])
  expect(run(8, t => gray([{ px, x: 20, y: 40 }], { bar: 25 + Math.round(t * 30) }))).toHaveLength(1)
})

test('a page that turns as soon as it is full keeps its last notes', () => {
  const all = (p: number) => Array.from({ length: 16 }, (_, c): [number, number, number] => [c, (c * 5 + p) % 6, (c + p) % 4])
  const kept = run(12, t => { const p = Math.min(2, Math.floor(t / 4)); return sheet(all(p).slice(0, Math.floor((t - p * 4) * 4) + 1)) })
  expect(kept).toHaveLength(3)
  expect(kept[0]!.t).toBe(3.5)
  expect(kept[1]!.t).toBe(7.5)
  expect(kept[0]!.grew).toBe(true)
})

test.each([0.6, 1, 1.5, 2, 3])('a fade of %s s never leaves a blend in a kept frame', len => {
  for (const phase of [0, 0.2, 0.4]) {
    const pages = [1, 2].map(pageOf), start = 4 + phase
    const at = (t: number) => Math.min(1, Math.max(0, (t - start) / len))
    const kept = run(9, t => gray([{ px: strip(2), x: 20, y: 40 }], { mix: { with: pages[0]!, f: 1 - at(t) } }))
    expect(kept, `${len}/${phase}`).toHaveLength(2)
    expect(at(kept[0]!.t), `${len}/${phase} old`).toBe(0)
    expect(at(kept[1]!.t), `${len}/${phase} new`).toBeGreaterThan(0.93)
  }
})

test('a scrolling video that loops is switched off from the restart on', () => {
  const long = strip(5, 900)
  const kept = run(25, t => { const u = t % 12.5; return gray([{ px: long, x: 20 - Math.round(Math.min(580, Math.max(0, u - 1) * 60)), y: 40 }]) })
  const restart = kept.findIndex((k, i) => i > 0 && k.how === 'page')
  expect(restart).toBeGreaterThan(1)
  expect(kept.slice(0, restart).every(k => k.sameAs === null)).toBe(true)
  expect(kept.slice(restart).every(k => k.sameAs !== null)).toBe(true)
})

test('a picture without staves that never settles is reported', () => {
  const d = createDetector()
  for (let t = 0; t < 8; t += 0.5) d.push(t, gray([], { paper: (x, y) => ([0, 1, 2, 3].some(c => (x - 160 - 130 * Math.sin(t * 2.3 + c * 1.7)) ** 2 + (y - 90 - 60 * Math.cos(t * 3.1 + c)) ** 2 < 900) ? 200 : 40) }))
  d.finish()
  expect(d.restless()).toBe(true)
  const still = createDetector()
  for (let t = 0; t < 8; t += 0.5) still.push(t, pageOf(1))
  still.finish()
  expect(still.restless()).toBe(false)
})

test('a text tab, with dashes for strings, is found beside a moving picture', () => {
  const text = (p: number) => notes([1, 4, 7, 10, 13].map((c, i): [number, number, number] => [c, (c * p + i) % 6, p])).map((row, y) => row.map((on, x) => on && ((y - 4) % 10 !== 0 || x % 6 < 4)))
  const kept = run(11.5, t => gray([{ px: text(1 + Math.floor(t / 4)), x: 20, y: 90 }], { paper: (x, y) => (y < 60 && (x - 160 - 90 * Math.sin(t * 2.3)) ** 2 + (y - 30) ** 2 < 500 ? 90 : 250) }))
  expect(kept.map(k => k.how)).toEqual(['start', 'page', 'page'])
})

test('pages where only the numbers change, not their places, are all kept', () => {
  const at: [number, number][] = [[1, 4], [5, 5], [9, 4], [13, 5]]
  const pages = [0, 1, 2].map(p => gray([{ px: notes(at.map(([c, l]) => [c, l, p])), x: 20, y: 40 }]))
  expect(run(11.5, t => pages[Math.floor(t / 4)]!).map(k => [k.how, k.sameAs])).toEqual([['start', null], ['page', null], ['page', null]])
})

test.each([0.4, 0.5, 0.6])('a fade that lingers %s of the way adds no page', part => {
  const pages = [0, 1].map(p => gray([{ px: notes([0, 3, 6, 9, 12, 15].map((c, i) => [c, (c * (p + 1) + i) % 6, p])), x: 20, y: 40 }]))
  const f = (t: number) => (t < 3 ? 0 : t < 5 ? part : 1)
  const kept = run(8, t => gray([], { mix: { with: pages[0]!, f: 1 - f(t) }, paper: (x, y) => pages[1]!.data[y * 320 + x]! }))
  expect(kept).toHaveLength(2)
  expect(kept.map(k => f(k.t))).toEqual([0, 1])
})

/** Which part of the strip the kept frames show, 0-1. */
function covered(kept: ReturnType<typeof run>, at: (t: number) => number, end: number): number {
  let to = 0, seen = 0
  for (const k of kept) { const x = at(k.t); seen += Math.max(0, x + 320 - Math.max(to, x)); to = Math.max(to, x + 320) }
  return seen / end
}
test.each([
  ['nothing over it', 60, {}], ['a playhead standing still', 60, { bar: 110 }], ['a fast scroll and a playhead', 140, { bar: 110 }], ['a slow scroll and a playhead', 24, { bar: 200 }],
])('a tab that never stops scrolling is followed to the end: %s', (_, speed, over) => {
  const long = strip(5, speed * 20 + 400), at = (t: number) => Math.round(t * speed)
  const kept = run(20, t => gray([{ px: long, x: -at(t), y: 40 }], over))
  expect(covered(kept, at, at(20) + 320)).toBeGreaterThan(0.98)
  expect(kept.slice(1).every(k => k.how === 'scroll')).toBe(true)
  let sum = 0
  for (const k of kept) { sum += k.shift; expect(Math.abs(sum * 320 - at(k.t))).toBeLessThan(6) }
})

test('one bad picture does not end the following', () => {
  const long = strip(5, 2000), at = (t: number) => Math.round(t * 70)
  const kept = run(20, t => (t === 6 || t === 13.5 ? gray([]) : gray([{ px: long, x: -at(t), y: 40 }], { bar: 110 })))
  expect(covered(kept, at, at(20) + 320)).toBeGreaterThan(0.95)
})

test('a still playhead over a scrolling tab is reported, with the moments between kept frames', () => {
  const long = strip(5, 1400), d = createDetector()
  for (let t = 0; t <= 12; t += 0.5) d.push(t, gray([{ px: long, x: -Math.round(t * 70), y: 40 }], { bar: 110 }))
  const kept = d.finish()
  expect(d.layout().fixed.some(f => Math.abs(f - 111 / 320) < 0.02)).toBe(true)
  expect(d.layout().gap! * 320).toBeCloseTo(10, 0)
  for (const k of kept) for (const p of k.track ?? []) expect(Math.abs(p.at * 320 - (Math.round(p.t * 70) - Math.round(k.t * 70)))).toBeLessThan(5)
  expect(kept.flatMap(k => k.track ?? []).length).toBeGreaterThan(10)
})

/** White numbers and very faint strings on black, few notes, a still coloured line: as many Shorts look. */
const dim = (x0: number, len = 2400) => {
  const px = notes(Array.from({ length: Math.floor((len - 20) / 16) }, (_, c): [number, number, number] => [c, (c * 5) % 6, c % 4]).filter((_, i) => i % 5 === 0 || i % 7 === 0), len)
  const g = gray([], { paper: 18 })
  for (let y = 0; y < 60; y++) for (let x = 0; x < 320; x++) {
    const on = px[y]![x + x0], line = y % 10 === 4 && y < 56
    g.data[(y + 40) * 320 + x] = on && !line ? 235 : line ? 48 : 18
  }
  for (let y = 36; y < 100; y++) for (let x = 70; x < 76; x++) g.data[y * 320 + x] = 105
  return g
}
test('faint strings beside bright numbers are found, from the first picture to the last', () => {
  const at = (t: number) => Math.round(t * 55)
  const kept = run(30, t => dim(at(t)))
  expect(kept[0]!.t).toBe(0)
  expect(covered(kept, at, at(30) + 320)).toBeGreaterThan(0.98)
  expect(kept.slice(1).every(k => k.how === 'scroll')).toBe(true)
})

test('when the tab moves up on the screen, the rows still hold all of it', () => {
  const d = createDetector()
  for (let t = 0; t < 8; t += 0.5) d.push(t, gray([{ px: strip(1), x: 20, y: t < 6 ? 70 : 50 }]))
  d.finish()
  const rows = d.layout().rows!
  expect(rows.top * 180).toBeLessThanOrEqual(1)
  expect(rows.bottom * 180).toBeGreaterThanOrEqual(70 + 54 + 45)
})

test('the edges of the paper are not strings, even at the distance of a string', () => {
  // a white strip on a dark, moving picture; its margins are as wide as the gap between two strings
  const long = strip(5, 1600), at = (t: number) => Math.round(t * 60), d = createDetector()
  const pic = (t: number) => {
    const g = gray([], { paper: (x, y) => ((x - 160 - 120 * Math.sin(t * 2.1)) ** 2 + (y - 125) ** 2 < 900 ? 190 : 50) })
    for (let y = 0; y < 70; y++) for (let x = 0; x < 320; x++) {
      const on = y >= 6 && y < 66 && long[y - 6]![x + at(t)]
      g.data[(y + 30) * 320 + x] = on ? 20 : y === 0 || y === 69 ? 150 : 250
    }
    return g
  }
  for (let t = 0; t <= 18; t += 0.5) d.push(t, pic(t))
  const kept = d.finish()
  expect(d.layout().strings).toBe(6)
  expect(d.lost()).toBe(0)
  expect(covered(kept, at, at(18) + 320)).toBeGreaterThan(0.98)
})

/** A tab that never stands still, started over every `len` seconds. */
const looping = (speed: number, len: number, over = {}) => { const long = strip(5, speed * len + 700); return (t: number) => gray([{ px: long, x: -Math.round((t % len) * speed), y: 40 }], over) }
test.each([[60, 10.3, 24], [60, 10.8, 30], [90, 9.2, 26], [30, 12.6, 30]])('a video that starts over while its tab scrolls at %s is not joined to one tab', (speed, len, end) => {
  const kept = run(end, looping(speed, len, { bar: 110 }))
  const starts = kept.filter(k => k.how !== 'scroll')
  // one run for each time round, and only the first is not marked as seen before
  expect(starts.map(k => Math.floor(k.t / len))).toEqual(Array.from({ length: Math.ceil(end / len) }, (_, i) => i))
  expect(kept.filter(k => k.t < len).every(k => k.sameAs === null)).toBe(true)
  expect(kept.filter(k => k.t > len && k.sameAs === null).map(k => [k.t, k.how, k.shift])).toEqual([])
  // up to the restart the tab is whole
  const first = kept.filter(k => k.t < len), last = first.at(-1)!
  expect(Math.max(last.t, ...(last.track ?? []).map(p => p.t))).toBeGreaterThan(len - 1.05)
})
test('a cut to another part of a scrolling tab starts a new run that is not called a repeat', () => {
  const a = strip(5, 1500), b = strip(9, 1500)
  const kept = run(20, t => gray([{ px: t < 10.2 ? a : b, x: -Math.round((t % 10.2) * 60), y: 40 }]))
  expect(kept.filter(k => k.how !== 'scroll')).toHaveLength(2)
  expect(kept.every(k => k.sameAs === null)).toBe(true)
})
test('a scrolling tab that moves a little up or down on the way is still one tab', () => {
  const long = strip(5, 2000), at = (t: number) => Math.round(t * 60)
  for (const by of [-2, 2, 3]) {
    const kept = run(20, t => gray([{ px: long, x: -at(t), y: t < 12 ? 40 : 40 + by }], { bar: 110 }))
    expect(kept.slice(1).map(k => k.how).filter(h => h !== 'scroll'), String(by)).toEqual([])
    expect(Math.abs(kept.reduce((s, k) => s + k.shift, 0) * 320 - at(kept.at(-1)!.t))).toBeLessThan(8)
  }
})
test('a round is known again when the tab moves up or down near its end', () => {
  const long = strip(5, 1500), len = 12.3
  const kept = run(24, t => { const u = t % len; return gray([{ px: long, x: -Math.round(u * 60), y: u < 10 ? 40 : 46 }], { bar: 110 }) })
  expect(kept.filter(k => k.t > len && k.sameAs === null).map(k => k.t)).toEqual([])
  expect(kept.filter(k => k.t < len && k.sameAs !== null)).toEqual([])
})
test('a second round that ends differently is not switched off', () => {
  for (const differs of [80, 120, 160]) {
    const a = strip(5, 1000), b = a.map((row, y) => row.map((v, x) => (x < 1000 - differs ? v : strip(9, 1000)[y]![x]!))), len = 11.2
    const kept = run(22.4, t => gray([{ px: t < len ? a : b, x: -Math.round((t % len) * 60), y: 40 }], { bar: 110 }))
    const second = kept.filter(k => k.t > len)
    expect(second[0]!.sameAs, `${differs}`).not.toBeNull()
    expect(second.at(-1)!.sameAs, `${differs}`).toBeNull()
  }
})
test('a second round that goes on past the first keeps its new end', () => {
  const long = strip(5, 1400), kept = run(24, t => gray([{ px: long, x: -Math.round((t < 10.2 ? t : t - 10.2) * 60), y: 40 }], { bar: 110 }))
  expect(kept.at(-1)!.sameAs).toBeNull()
})
