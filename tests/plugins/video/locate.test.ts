import type { Gray } from '../../../src/plugins/tabFromImage/video/detect'
import { locateTab } from '../../../src/plugins/tabFromImage/video/locate'

/** A window of 1600x900 with faint strings at x 600-1000, y 200-275, covered by numbers and a playhead. */
function window(o: { strings?: number; shade?: number; noise?: number } = {}): Gray {
  const { strings = 6, shade = 50, noise = 0 } = o, W = 1600, H = 900, data = new Uint8Array(W * H).fill(18)
  for (let y = 60; y < H; y += 23) for (let x = 10; x < 90; x++) data[y * W + x] = 200 // a menu at the left
  for (let x = 0; x < W; x++) data[40 * W + x] = 90 // one line across the page
  for (let s = 0; s < strings; s++) for (let x = 600; x < 1000; x++) data[(200 + s * 15) * W + x] = shade
  for (const [x, s] of [[640, 1], [720, 1], [800, 2], [930, 3]] as const) for (let y = -5; y <= 5; y++) for (let i = 0; i < 16; i++) data[(200 + s * 15 + y) * W + x + i] = (i * 7 + y * 3) % 5 < 2 ? 240 : 18
  for (let y = 190; y < 285; y++) for (let x = 690; x < 710; x++) data[y * W + x] = 110
  for (let y = 400; y < 800; y++) for (let x = 600; x < 1000; x++) data[y * W + x] = 100 + ((x * 31 + y * 17 + noise * 13) % 97)
  return { width: W, height: H, data }
}

test('a small, faint tab is found in a picture of a whole window', () => {
  const r = locateTab([window(), window({ noise: 1 }), window({ noise: 2 })])!
  expect(r.x * 1600).toBeGreaterThan(550); expect(r.x * 1600).toBeLessThanOrEqual(600)
  expect((r.x + r.w) * 1600).toBeGreaterThanOrEqual(999); expect((r.x + r.w) * 1600).toBeLessThan(1030)
  expect(r.y * 900).toBeLessThan(160); expect((r.y + r.h) * 900).toBeGreaterThan(300); expect(r.h * 900).toBeLessThan(260)
})

test('without at least four strings there is no tab', () => {
  expect(locateTab([window({ strings: 3 }), window({ strings: 3 })])).toBeNull()
  expect(locateTab([window({ strings: 0 })])).toBeNull()
})

test('the edges of a white box around the tab are not taken for strings', () => {
  const W = 1600, H = 900, data = new Uint8Array(W * H).fill(40)
  for (let y = 200; y < 200 + 7 * 20; y++) for (let x = 500; x < 1100; x++) data[y * W + x] = y === 200 || y === 339 ? 150 : 250
  for (let s = 1; s <= 6; s++) for (let x = 500; x < 1100; x++) data[(200 + s * 20) * W + x] = 120
  const r = locateTab([{ width: W, height: H, data }])!
  // six strings from 220 to 320, with six gaps above and five below
  expect(r.y * 900).toBeCloseTo(220 - 6 * 20, 0)
  expect((r.y + r.h) * 900).toBeCloseTo(320 + 5 * 20, 0)
})
