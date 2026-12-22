// @vitest-environment jsdom
import { canRecord, record } from '../../../src/plugins/tabFromImage/video/record'
import { findTab, MAX_SECONDS, openVideo, scan, type VideoSource } from '../../../src/plugins/tabFromImage/video/source'
import { gray, notes, strip } from './synth'

class FakeVideo extends EventTarget {
  static next: Partial<{ duration: number; real: number; width: number; error: boolean; stall: boolean }> = {}
  o = FakeVideo.next
  duration = this.o.duration ?? 5
  videoWidth = this.o.width ?? 640
  videoHeight = this.videoWidth ? 360 : 0
  muted = false; preload = ''; playsInline = false; readyState = 4
  private at = 0
  loads = 0
  private _src = ''
  get src() { return this._src }
  set src(v: string) { this._src = v; if (v) queueMicrotask(() => this.dispatchEvent(new Event(this.o.error ? 'error' : 'loadeddata'))) }
  get currentTime() { return this.at }
  set currentTime(t: number) {
    if (this.o.stall) return
    if (!Number.isFinite(this.duration) && t > 1e6) { this.duration = this.o.real ?? 7; this.at = this.duration; queueMicrotask(() => { this.dispatchEvent(new Event('durationchange')); this.dispatchEvent(new Event('seeked')) }); return }
    this.at = t
    queueMicrotask(() => this.dispatchEvent(new Event('seeked')))
  }
  removeAttribute() { this._src = '' }
  load() { this.loads++ }
  pause() {}
}
let made: FakeVideo[] = []
const revoked: string[] = []
beforeEach(() => {
  made = []; revoked.length = 0; FakeVideo.next = {}
  URL.createObjectURL = () => 'blob:x'
  URL.revokeObjectURL = u => { revoked.push(u) }
})
const opts = { element: () => { const v = new FakeVideo(); made.push(v); return v as unknown as HTMLVideoElement }, timeout: 40 }
const blob = new Blob(['x'], { type: 'video/mp4' })

test('an unplayable file, one without a picture, and a stalled seek reject with a message', async () => {
  FakeVideo.next = { error: true }
  await expect(openVideo(blob, opts)).rejects.toThrow('This video cannot be played here. Try an MP4 (H.264) or WebM file.')
  expect(revoked).toEqual(['blob:x'])
  FakeVideo.next = { width: 0 }
  await expect(openVideo(blob, opts)).rejects.toThrow('This video cannot be played here.')
  FakeVideo.next = { stall: true }
  const v = await openVideo(blob, opts)
  await expect(v.gray(2, { x: 0, y: 0, w: 1, h: 1 })).rejects.toThrow('stopped responding at 0:02')
})

test('a recording whose duration is Infinity gets its real duration', async () => {
  FakeVideo.next = { duration: Infinity, real: 12 }
  expect((await openVideo(blob, opts)).duration).toBe(12)
})

test('a video over 10 minutes is refused', async () => {
  FakeVideo.next = { duration: MAX_SECONDS + 1 }
  await expect(openVideo(blob, opts)).rejects.toThrow('longer than 10 minutes')
})

test('close frees the object URL and the element', async () => {
  const v = await openVideo(blob, opts)
  v.close(); v.close()
  expect(revoked).toEqual(['blob:x'])
  expect(made[0]!.src).toBe('')
})

const whole = { x: 0, y: 0, w: 1, h: 1 }
/** `times` are the samples, `looks` the full-size pictures taken first to find the tab */
function fakeSource(): VideoSource & { times: number[]; looks: number[] } {
  const times: number[] = [], looks: number[] = []
  return { times, looks, duration: 20, width: 640, height: 360, close: () => {}, png: async () => ({ mime: 'image/png', data: new Uint8Array() }), thumbnail: async () => '',
    gray: async (t, _r, width) => { (width ? looks : times).push(t); return gray([{ px: strip(t < 5 ? 1 : 2), x: 20, y: 40 }]) } }
}
test('scan samples twice a second inside the range and reports progress', async () => {
  const src = fakeSource(), seen: number[] = []
  const kept = await scan(src, { from: 3, to: 8, region: whole, signal: new AbortController().signal, onProgress: f => seen.push(f) })
  expect(src.looks).toHaveLength(6)
  expect(src.looks.every(t => t > 3 && t < 8)).toBe(true)
  expect(src.times).toEqual([3, 3.5, 4, 4.5, 5, 5.5, 6, 6.5, 7, 7.5, 8])
  expect(kept.map(k => k.how)).toEqual(['start', 'page'])
  expect(seen.at(-1)).toBe(1)
})

test('scan stops at once on abort', async () => {
  const src = fakeSource(), ctl = new AbortController()
  await expect(scan(src, { from: 0, to: 20, region: whole, signal: ctl.signal, onProgress: () => { if (src.times.length === 3) ctl.abort() } })).rejects.toThrow('Cancelled.')
  expect(src.times).toHaveLength(3)
})

test('recording: not offered without support; stop ends every track and gives the blob once', async () => {
  expect(canRecord()).toBe(false)
  const tracks = [{ stop: vi.fn(), addEventListener: vi.fn() }, { stop: vi.fn(), addEventListener: vi.fn() }]
  class FakeRecorder { state = 'inactive'; mimeType = 'video/webm'; ondataavailable: ((e: { data: Blob }) => void) | null = null; onstop: (() => void) | null = null
    start() { this.state = 'recording' }
    stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['abc']) }); this.onstop?.() } }
  vi.stubGlobal('MediaRecorder', FakeRecorder)
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getDisplayMedia: vi.fn(async () => ({ getTracks: () => tracks, getVideoTracks: () => tracks })) } })
  expect(canRecord()).toBe(true)
  const got: Blob[] = []
  const r = await record({ onStop: b => got.push(b) })
  r.stop(); r.stop()
  expect(got).toHaveLength(1)
  expect(got[0]!.size).toBe(3)
  expect(tracks.every(t => t.stop.mock.calls.length > 0)).toBe(true)
  // ending the share from the system's own button stops it too
  await record({ onStop: b => got.push(b) })
  tracks[0]!.addEventListener.mock.calls.at(-1)![1]()
  expect(got).toHaveLength(2)
  // discard gives nothing
  const d = await record({ onStop: b => got.push(b) })
  d.discard()
  expect(got).toHaveLength(2)
  vi.unstubAllGlobals()
})

test('scan looks between samples for the fullest moment of a page that was filling in', async () => {
  const all = Array.from({ length: 16 }, (_, c): [number, number, number] => [c, (c * 5) % 6, c % 4])
  const src: VideoSource = { ...fakeSource(), gray: async t => gray([{ px: notes(t < 4 ? all.slice(0, Math.floor(t * 4 + 1e-6) + 1) : [[3, 2, 1], [9, 4, 2], [12, 1, 0]]), x: 20, y: 40 }]) }
  const kept = await scan(src, { from: 0, to: 8, region: whole, signal: new AbortController().signal, onProgress: () => {} })
  expect(kept).toHaveLength(2)
  expect(kept[0]!.t).toBeGreaterThanOrEqual(3.75)
  expect(kept[0]!.t).toBeLessThan(4)
})

test('a scroll too fast for two pictures a second is sampled more often, and comes as strips', async () => {
  const long = strip(5, 6400), times: number[] = []
  const src: VideoSource = { ...fakeSource(), gray: async t => { times.push(t); return gray([{ px: long, x: -Math.round(t * 380), y: 40 }]) } }
  const kept = await scan(src, { from: 0, to: 15, region: whole, signal: new AbortController().signal, onProgress: () => {} })
  expect(times.length).toBeGreaterThan(90)
  const wide = kept.map(k => k.strip!.width)
  expect(kept.reduce((sum, k, i) => sum + k.shift * wide[i]!, 0) + wide[wide.length - 1]!).toBeCloseTo(1 + 15 * 380 / 320, 0)
  expect(kept[kept.length - 1]!.strip!.until).toBeCloseTo(15, 0)
})

/** A 640x360 screen where the tab covers only the part x 200-520, y 120-180; `region` crops it like the real thing. */
const screen = (tab: (t: number) => boolean[][]): VideoSource => ({ ...fakeSource(), gray: async (t, r) => {
  const px = tab(t), W = Math.round(r.w * 640), H = Math.round(r.h * 360), data = new Uint8Array(W * H)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const sx = (r.x + (x + 0.5) / W * r.w) * 640, sy = (r.y + (y + 0.5) / H * r.h) * 360
    const i = Math.floor(sx - 200), j = Math.floor((sy - 120))
    data[y * W + x] = i >= 0 && i < 320 && j >= 0 && j < 60 ? (px[j]![i] ? 20 : 250) : 90
  }
  return { width: W, height: H, data }
} })

test('a small tab in a large picture is found and looked at from close', async () => {
  const long = strip(5, 1600), regions: { x: number; w: number }[] = []
  const src = screen(t => long.map(row => row.slice(Math.round(t * 40), Math.round(t * 40) + 320)))
  const kept = await scan(src, { from: 0, to: 15, region: whole, signal: new AbortController().signal, onProgress: () => {}, onRegion: r => regions.push(r) })
  expect(regions).toHaveLength(1)
  expect(regions[0]!.x).toBeCloseTo(200 / 640, 1)
  expect(regions[0]!.w).toBeCloseTo(320 / 640, 1)
  expect(kept[0]!.t).toBe(0)
  expect(kept[kept.length - 1]!.strip!.until).toBe(15)
})

test('a stretch where no tab was seen is said, not skipped in silence', async () => {
  const hints: string[] = []
  const src: VideoSource = { ...fakeSource(), gray: async t => gray(t < 6 ? [] : [{ px: strip(t < 12 ? 1 : 2), x: 20, y: 40 }]) }
  await scan(src, { from: 0, to: 18, region: whole, signal: new AbortController().signal, onProgress: () => {}, onHint: h => hints.push(h) })
  expect(hints.join(' ')).toContain('No tab was seen at 0:00–0:06')
})

test('findTab gives the place of the tab, null without one, and stops on abort', async () => {
  const src = screen(() => strip(5, 320)), o = { from: 0, to: 10, region: whole, signal: new AbortController().signal }
  const r = (await findTab(src, o))!
  expect(r.x).toBeCloseTo(200 / 640, 1); expect(r.w).toBeCloseTo(0.5, 1)
  expect(await findTab({ ...fakeSource(), gray: async () => gray([]) }, o)).toBeNull()
  const ctl = new AbortController(); ctl.abort()
  await expect(findTab(src, { ...o, signal: ctl.signal })).rejects.toThrow('Cancelled.')
})

test('with an exact region the scan does not look for the tab itself', async () => {
  const src = fakeSource(), regions: object[] = []
  await scan(src, { from: 0, to: 6, region: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, exact: true, signal: new AbortController().signal, onProgress: () => {}, onRegion: r => regions.push(r) })
  expect(src.looks).toEqual([]); expect(regions).toEqual([])
})

test('scan plays the video through where it can, and goes on by seeking where playing stopped', async () => {
  for (const stop of [20, 7]) {
    const src = fakeSource(), played: number[] = [], seen: number[] = []
    const watch: NonNullable<VideoSource['watch']> = async o => {
      let last = o.from
      for (let t = o.from; t <= Math.min(o.to, stop); t += o.step) { played.push(t); o.onFrame(t, await src.gray(t, o.region)); last = t }
      return last
    }
    const kept = await scan({ ...src, watch }, { from: 0, to: 12, region: whole, signal: new AbortController().signal, onProgress: f => seen.push(f) })
    expect(kept.map(k => k.how)).toEqual(['start', 'page'])
    expect(played.at(-1)).toBe(Math.min(12, stop))
    // every moment once, in order, to the end
    expect(src.times).toEqual(Array.from({ length: 25 }, (_, i) => i / 2))
    expect(seen.at(-1)).toBe(1)
  }
})
