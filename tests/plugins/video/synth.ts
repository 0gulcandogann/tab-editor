import type { Gray } from '../../../src/plugins/tabFromImage/video/detect'

export const W = 320, H = 180
/** A strip of "tab": string lines and fret-like marks whose pattern depends on `seed`, `len` px long. */
export function strip(seed: number, len = 280, height = 60): boolean[][] {
  let s = seed * 7919 + 13
  const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff)
  const px = Array.from({ length: height }, () => Array<boolean>(len).fill(false))
  for (let l = 0; l < 6; l++) px[4 + l * 10]!.fill(true)
  for (let x = 8; x + 6 < len; x += 16) {
    const top = 1 + Math.floor(rnd() * 6) * 10, code = Math.floor(rnd() * 32767)
    for (let j = 0; j < 7; j++) for (let i = 0; i < 5; i++) if ((code >> ((i * 7 + j * 3) % 15)) & 1) px[Math.min(height - 1, top + j)]![x + i] = true
  }
  return px
}
export interface Place { px: boolean[][]; x: number; y: number; upto?: number }
export function gray(places: Place[], opts: { paper?: number | ((x: number, y: number) => number); ink?: number; bar?: number; mix?: { with: Gray; f: number } } = {}): Gray {
  const { paper = 250, ink = 20 } = opts
  const data = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data[y * W + x] = typeof paper === 'function' ? paper(x, y) : paper
  for (const p of places) p.px.forEach((row, j) => row.forEach((on, i) => {
    const x = p.x + i, y = p.y + j
    if (x < 0 || x >= W || y < 0 || y >= H || (p.upto !== undefined && i > p.upto && (j - 4) % 10 !== 0)) return
    data[y * W + x] = on ? ink : 250
  }))
  if (opts.bar !== undefined) for (let y = 30; y < 100; y++) for (let x = opts.bar; x < opts.bar + 3; x++) data[y * W + x] = 90
  if (opts.mix) for (let i = 0; i < data.length; i++) data[i] = Math.round(data[i]! * (1 - opts.mix.f) + opts.mix.with.data[i]! * opts.mix.f)
  return { width: W, height: H, data }
}

/** A staff with single notes: [column 0-15, string 0-5, shape]. */
export function notes(list: [number, number, number][], len = 280): boolean[][] {
  const px = Array.from({ length: 60 }, () => Array<boolean>(len).fill(false))
  for (let l = 0; l < 6; l++) px[4 + l * 10]!.fill(true)
  for (const [col, str, shape] of list) for (let j = -3; j <= 3; j++) for (let i = 0; i < 5; i++) {
    const on = (0b101101110011010 >> ((i * (shape + 2) + (j + 3) * (shape + 1)) % 15)) & 1
    const row = px[4 + str * 10 + j]
    if (row && on) row[8 + col * 16 + i] = true
  }
  return px
}
