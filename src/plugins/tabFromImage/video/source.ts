/** Pictures out of a video, taken in the page: nothing is uploaded and no other program is needed. */
import { MAX_IMAGE_BYTES } from '../images'
import { createDetector, isFuller, type Gray, type Kept } from './detect'
import { locateTab } from './locate'
import { canPlayThrough, playThrough } from './play'
import type { Picture } from './reader'
import { toFewStrips } from './strip'

export const MAX_SECONDS = 600
const SAMPLE_WIDTH = 480
/** how the tab is looked for: this many full-size pictures, spread over the video */
const LOOKS = 6
const LOOK_WIDTH = 2560
/** Pictures up to this size are kept while playing, until they take this many bytes together, so that the strips need no seeking. */
const KEEP_PIXELS = 900_000
const KEEP_BYTES = 250_000_000
const STEP = 0.5
/** used when the tab moves too fast to be followed at STEP */
const FINE_STEP = 0.2
/**
 * Longest edge of a picture for the AI, and how far apart the strings are in it. Measured: with 17 the
 * AI put about 1 note in 100 on the wrong string, with 25 about 1 in 300, in the same time.
 */
const EDGE = 2000
const STRING_GAP = 25
/** For a long tab the numbers get smaller, down to this, so that it stays at about this many pictures. */
const SMALLEST_GAP = 17, MANY = 20

/** Part of the picture, as fractions of its width and height. */
export interface Region { x: number; y: number; w: number; h: number }

export interface VideoSource {
  duration: number
  width: number
  height: number
  /** `width` is the largest width of the picture; small by default */
  gray(t: number, region: Region, width?: number): Promise<Gray>
  /**
   * Plays the part fast and gives a small picture about every `step` seconds; resolves with the time
   * it got to. Missing where the browser cannot do it.
   */
  watch?(o: { from: number; to: number; step: number; region: Region; signal: AbortSignal; onFrame(t: number, gray: Gray): void }): Promise<number>
  /** the picture of a kept frame for the AI: one moment, or the strip of a scroll */
  png(frame: Kept, region: Region): Promise<Picture>
  /** a small JPEG as a data URL */
  thumbnail(frame: number | Kept, region: Region): Promise<string>
  close(): void
}

export const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

const UNPLAYABLE = 'This video cannot be played here. Try an MP4 (H.264) or WebM file.'

export async function openVideo(blob: Blob, opts: { element?: () => HTMLVideoElement; timeout?: number } = {}): Promise<VideoSource> {
  const { timeout = 10_000 } = opts
  const video = opts.element?.() ?? document.createElement('video')
  const url = URL.createObjectURL(blob)
  let open = true
  /** the region as it looked at the moments of the last watch */
  let kept: { region: Region; at: Map<number, Promise<Blob | null>> } | null = null
  const close = () => {
    if (!open) return
    open = false
    kept = null
    video.removeAttribute('src')
    video.load()
    URL.revokeObjectURL(url)
  }
  /** Starts something and waits for its event; an error or silence rejects. */
  const until = (event: string, start: () => void, problem: string, there = () => true) => new Promise<void>((resolve, reject) => {
    const end = (act: () => void) => {
      clearTimeout(timer)
      video.removeEventListener(event, ok)
      video.removeEventListener('error', bad)
      act()
    }
    const ok = () => { if (there()) end(resolve) } // a late event of an earlier seek is not ours
    const bad = () => end(() => reject(new Error(problem)))
    const timer = setTimeout(bad, timeout)
    video.addEventListener(event, ok)
    video.addEventListener('error', bad)
    start()
  })

  try {
    video.muted = true
    video.playsInline = true
    video.preload = 'auto'
    await until('loadeddata', () => { video.src = url }, UNPLAYABLE)
    if (!video.videoWidth || !video.videoHeight) throw new Error(UNPLAYABLE)
    // a recording does not know its length until it has been read to the end
    if (!Number.isFinite(video.duration)) await until('seeked', () => { video.currentTime = 1e9 }, UNPLAYABLE)
    if (!Number.isFinite(video.duration) || video.duration <= 0) throw new Error(UNPLAYABLE)
    if (video.duration > MAX_SECONDS) throw new Error('The video is longer than 10 minutes. Cut it, or record only the part with the tab.')
  } catch (e) {
    close()
    throw e
  }

  const { duration, videoWidth: width, videoHeight: height } = video
  let queue: Promise<unknown> = Promise.resolve()
  const seek = async (t: number) => {
    if (!open) throw new Error('Cancelled.')
    const to = Math.min(Math.max(0, t), Math.max(0, duration - 0.05))
    await until('seeked', () => { video.currentTime = to }, `The video stopped responding at ${clock(t)}.`, () => Math.abs(video.currentTime - to) < 0.2)
  }
  /** One picture at a time: the element has a single position. */
  const at = <T>(t: number, take: () => T | Promise<T>): Promise<T> => {
    const job = queue.then(async () => {
      await seek(t)
      return take()
    })
    queue = job.catch(() => {})
    return job
  }
  const draw = (r: Region, maxWidth: number, maxEdge = Infinity) => {
    const w = r.w * width, h = r.h * height
    const scale = Math.min(1, maxWidth / w, maxEdge / Math.max(w, h))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    const g = canvas.getContext('2d', { willReadFrequently: true })!
    g.drawImage(video, r.x * width, r.y * height, w, h, 0, 0, canvas.width, canvas.height)
    return { canvas, g }
  }

  /** A region as it was at a moment: kept from the last watch, or fetched by seeking. */
  const withPicture = async (t: number, region: Region, use: (img: CanvasImageSource, w: number, h: number, x: number, y: number) => void) => {
    const same = kept && (['x', 'y', 'w', 'h'] as const).every(k => kept!.region[k] === region[k])
    const blob = same ? await kept!.at.get(t) : null
    if (!blob) { await at(t, () => use(video, region.w * width, region.h * height, region.x * width, region.y * height)); return }
    const img = await createImageBitmap(blob)
    use(img, img.width, img.height, 0, 0)
    img.close()
  }
  /** Puts the slices of a strip next to each other; one moment is a strip of one slice. */
  const stitch = async (frame: Kept, region: Region, edge: number) => {
    const strip = frame.strip ?? { width: 1, slices: [{ t: frame.t, from: 0, to: 1, x: 0 }] }
    const rows = frame.rows ?? { top: 0, bottom: 1 }
    const w = region.w * width, h = (rows.bottom - rows.top) * region.h * height
    const scale = Math.min(1, edge / (w * strip.width), edge / h)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(w * strip.width * scale))
    canvas.height = Math.max(1, Math.round(h * scale))
    const g = canvas.getContext('2d')!
    for (const s of strip.slices) {
      // whole pixels, so that no seam shows
      const x = Math.round(s.x * w * scale), end = Math.round((s.x + s.to - s.from) * w * scale)
      if (end > x) await withPicture(s.t, region, (img, iw, ih, ix, iy) => {
        g.drawImage(img, ix + s.from * iw, iy + rows.top * ih, (end - x) / scale * (iw / w), (rows.bottom - rows.top) * ih, x, 0, end - x, canvas.height)
      })
    }
    return canvas
  }

  /** a picture made small and grey */
  const grayOf = (from: HTMLCanvasElement, wide: number): Gray => {
    const w = Math.min(from.width, wide), h = Math.max(1, Math.round(from.height * w / from.width))
    let g = from.getContext('2d', { willReadFrequently: true })!
    if (w < from.width) {
      const small = document.createElement('canvas')
      small.width = w
      small.height = h
      g = small.getContext('2d', { willReadFrequently: true })!
      g.drawImage(from, 0, 0, w, h)
    }
    const px = g.getImageData(0, 0, w, h).data
    const data = new Uint8Array(w * h)
    for (let i = 0, p = 0; i < data.length; i++, p += 4) data[i] = (px[p]! * 77 + px[p + 1]! * 150 + px[p + 2]! * 29) >> 8
    return { width: w, height: h, data }
  }
  const watch: NonNullable<VideoSource['watch']> = o => {
    const job = queue.then(() => {
      if (!open) throw new Error('Cancelled.')
      const keep = o.region.w * width * o.region.h * height <= KEEP_PIXELS
      let bytes = 0
      const mine = kept = { region: o.region, at: new Map<number, Promise<Blob | null>>() }
      return playThrough(video, { from: o.from, to: o.to, step: o.step, signal: o.signal, seek, onFrame: t => {
        if (!open) return
        // the video plays on while this runs: the kept picture and the measured one must be the same
        // moment, so both come from one drawing
        const full = keep && bytes < KEEP_BYTES, { canvas } = draw(o.region, full ? Infinity : SAMPLE_WIDTH * 2)
        if (full) mine.at.set(t, new Promise(done => canvas.toBlob(b => { bytes += b?.size ?? 0; done(b) }, 'image/png')))
        o.onFrame(t, grayOf(canvas, SAMPLE_WIDTH))
      } })
    })
    queue = job.catch(() => {})
    return job
  }

  return {
    duration, width, height, close,
    ...(canPlayThrough(video) ? { watch } : {}),
    gray: (t, region, wide = SAMPLE_WIDTH) => at(t, () => grayOf(draw(region, wide).canvas, wide)),
    png: async (frame, region) => {
      for (const edge of [EDGE, 1400, 1000]) {
        const canvas = await stitch(frame, region, edge)
        const png = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'))
        if (png && png.size <= MAX_IMAGE_BYTES) return { mime: 'image/png' as const, data: new Uint8Array(await png.arrayBuffer()), gray: grayOf(canvas, canvas.width) }
      }
      throw new Error(`The picture at ${clock(frame.t)} could not be read.`)
    },
    thumbnail: async (frame, region) =>
      (typeof frame === 'number' ? await at(frame, () => draw(region, 960).canvas) : await stitch(frame, region, 960)).toDataURL('image/jpeg', 0.8),
  }
}

/** The part of a region between two rows. */
const narrow = (r: Region, rows: Kept['rows']): Region => (rows ? { ...r, y: r.y + rows.top * r.h, h: (rows.bottom - rows.top) * r.h } : r)

/** Where in the region the tab is, looked up at full size: in a recording of a whole window it is small. Null when not found. */
export async function findTab(src: VideoSource, o: { from: number; to: number; region: Region; signal: AbortSignal }): Promise<Region | null> {
  const looks: Gray[] = []
  for (let i = 0; i < LOOKS; i++) {
    if (o.signal.aborted) throw new Error('Cancelled.')
    looks.push(await src.gray(o.from + (o.to - o.from) * (i + 0.5) / LOOKS, o.region, LOOK_WIDTH))
  }
  if (o.signal.aborted) throw new Error('Cancelled.')
  const spot = locateTab(looks), r = o.region
  return spot && { x: r.x + spot.x * r.w, y: r.y + spot.y * r.h, w: spot.w * r.w, h: spot.h * r.h }
}

/** Samples the video twice a second and returns the frames where the tab changes; a scroll comes as strips. */
export async function scan(src: VideoSource, o: {
  from: number; to: number; region: Region; signal: AbortSignal; onProgress(fraction: number): void
  /** use the region as it is; otherwise the tab is looked for inside it first */
  exact?: boolean
  /** a hint for the user about the result */
  onHint?(text: string): void
  /** the tab covers only this part of the region; the frames are from there */
  onRegion?(region: Region): void
}): Promise<Kept[]> {
  let region = o.region
  const spot = o.exact ? null : await findTab(src, o)
  if (spot) { region = spot; o.onRegion?.(region) }
  const watch = async (step: number) => {
    const detector = createDetector()
    const progress = (t: number) => o.onProgress(Math.min(1, (t - o.from) / Math.max(step, o.to - o.from)))
    let next = o.from
    if (src.watch) next = step + await src.watch({ from: o.from, to: o.to, step, region, signal: o.signal, onFrame: (t, g) => { detector.push(t, g); progress(t) } })
    // from moment to moment: all of it, or what playing left over
    for (let i = 0, t = next; t <= o.to + 1e-6; i++, t = next + i * step) {
      if (o.signal.aborted) throw new Error('Cancelled.')
      detector.push(t, await src.gray(t, region))
      progress(t)
    }
    o.onProgress(1)
    if (o.signal.aborted) throw new Error('Cancelled.')
    return { detector, kept: detector.finish() }
  }
  let { detector, kept } = await watch(STEP)
  if (detector.lost() > 0.15) {
    const fine = await watch(FINE_STEP)
    if (fine.detector.lost() < detector.lost()) ({ detector, kept } = fine)
  }
  // a page that was filling in may have got its last notes between two samples
  for (const [i, k] of kept.entries()) {
    if (!k.grew || kept[i + 1]?.how === 'scroll') continue
    let best = await src.gray(k.t, region)
    for (let t = k.t + 0.1; t < k.t + STEP && t <= o.to; t += 0.1) {
      if (o.signal.aborted) throw new Error('Cancelled.')
      const g = await src.gray(t, region)
      if (isFuller(best, g)) { best = g; k.t = t }
    }
  }
  if (detector.restless()) o.onHint?.('The picture kept moving, so pages may be missing. Go back and pull the frame closer around the tab.')
  const { gap, fixed, rows } = detector.layout()
  const seen = detector.seen(), missing: string[] = []
  if (seen.length) [o.from, ...seen, o.to].reduce((a, b) => { if (b - a >= 3) missing.push(`${clock(a)}–${clock(b)}`); return b })
  if (missing.length) o.onHint?.(`No tab was seen at ${missing.join(', ')}. If there is tab there, go back and check that the frame holds it.`)
  const pixels = region.w * src.width
  const wides = [STRING_GAP, 21, SMALLEST_GAP].map(want => EDGE / (pixels * (gap ? Math.min(1, want / (gap * pixels)) : 1)))
  return toFewStrips(kept, { fixed, rows }, wides, MANY)
}
