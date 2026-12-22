// @vitest-environment jsdom
import { canPlayThrough, playThrough } from '../../../src/plugins/tabFromImage/video/play'

/** Plays 30 pictures a second of video; `drop` says which are never shown at a speed; `stop` halts it. */
class Player extends EventTarget {
  currentTime = 0; playbackRate = 1; paused = true; duration = 10
  rates: number[] = []; seeks: number[] = []
  private cb: ((now: number, m: { mediaTime: number }) => void) | null = null
  private timer: ReturnType<typeof setInterval> | undefined
  constructor(private o: { drop?: (t: number, rate: number) => boolean; stop?: number } = {}) { super() }
  requestVideoFrameCallback(cb: (now: number, m: { mediaTime: number }) => void) { this.cb = cb; return 1 }
  cancelVideoFrameCallback() { this.cb = null }
  async play() {
    this.paused = false; this.rates.push(this.playbackRate); clearInterval(this.timer)
    this.timer = setInterval(() => {
      if (this.o.stop !== undefined && this.currentTime >= this.o.stop) return
      this.currentTime += this.playbackRate / 60
      if (this.currentTime >= this.duration) { this.pause(); this.dispatchEvent(new Event('ended')); return }
      if (this.o.drop?.(this.currentTime, this.playbackRate)) return
      const cb = this.cb; this.cb = null; cb?.(0, { mediaTime: this.currentTime })
    }, 1)
  }
  pause() { this.paused = true; clearInterval(this.timer) }
}
async function go(p: Player, o: { from?: number; to?: number; step?: number; signal?: AbortSignal } = {}) {
  const times: number[] = []
  const to = await playThrough(p as unknown as HTMLVideoElement, { from: 0, to: 10, step: 0.5, signal: new AbortController().signal,
    seek: async t => { p.seeks.push(t); p.currentTime = t }, onFrame: t => { times.push(t) }, ...o })
  return { times, to }
}
const gaps = (times: number[]) => times.slice(1).map((t, i) => t - times[i]!)

test('plays fast and gives a picture about every step, the first and the last included', async () => {
  const p = new Player(), { times, to } = await go(p)
  expect(p.rates).toEqual([8])
  expect([times[0], times.at(-1), to]).toEqual([0, 10, 10])
  expect(Math.max(...gaps(times))).toBeLessThanOrEqual(0.76)
  expect(times.length).toBeGreaterThan(14)
  expect(p.seeks).toEqual([0, 10])
  expect(p.paused).toBe(true)
})

test('dropped pictures are fetched by seeking, and it plays on more slowly', async () => {
  const p = new Player({ drop: (t, rate) => rate === 8 && t > 3 && t < 6 }), { times } = await go(p)
  expect(p.rates).toEqual([8, 4])
  expect(Math.max(...gaps(times))).toBeLessThanOrEqual(0.76)
  expect(gaps(times).every(g => g > 0)).toBe(true)
  expect(p.seeks.length).toBeGreaterThan(4)
})

test('a video that stops playing gives back where it got, without waiting for ever', async () => {
  const p = new Player({ stop: 4 }), { times, to } = await go(p)
  expect(to).toBeGreaterThan(3); expect(to).toBeLessThan(4.2)
  expect(times.at(-1)).toBe(to)
  expect(p.paused).toBe(true)
})

test('only the chosen part is played, and abort stops at once', async () => {
  const { times } = await go(new Player(), { from: 2, to: 5 })
  expect([times[0], times.at(-1)]).toEqual([2, 5])
  const ctl = new AbortController(), p = new Player(), run = go(p, { signal: ctl.signal })
  setTimeout(() => ctl.abort(), 15)
  await expect(run).rejects.toThrow('Cancelled.')
  expect(p.paused).toBe(true)
})

test('it is used only where the browser reports its pictures', () => {
  expect(canPlayThrough(new Player() as unknown as HTMLVideoElement)).toBe(true)
  expect(canPlayThrough({} as HTMLVideoElement)).toBe(false)
})

test('when the pictures stop but the video plays on to its end, the rest is still fetched', async () => {
  // hidden window: no pictures from 5 on, and then either the end comes or they return past the chosen part
  for (const o of [{ p: new Player({ drop: t => t > 5 }), to: 10 }, { p: new Player({ drop: t => t > 3 && t < 6.5 }), to: 6 }]) {
    const { times, to } = await go(o.p, { to: o.to })
    expect(to).toBe(o.to)
    expect(times.at(-1)).toBe(o.to)
    expect(Math.max(...gaps(times))).toBeLessThanOrEqual(0.76)
  }
})
