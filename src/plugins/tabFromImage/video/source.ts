/** Pictures out of a video, taken in the page: nothing is uploaded and no other program is needed. */
import type { AiImage } from '../../api'
import { MAX_IMAGE_BYTES } from '../images'
import { createDetector, isFuller, type Gray, type Kept } from './detect'

export const MAX_SECONDS = 600
const SAMPLE_WIDTH = 480
const STEP = 0.5

/** Part of the picture, as fractions of its width and height. */
export interface Region { x: number; y: number; w: number; h: number }

export interface VideoSource {
  duration: number
  width: number
  height: number
  gray(t: number, region: Region): Promise<Gray>
  /** `rows` narrows the region to a part of its height */
  png(t: number, region: Region, rows: Kept['rows']): Promise<AiImage>
  /** a small JPEG as a data URL */
  thumbnail(t: number, region: Region): Promise<string>
  close(): void
}

export const clock = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`

const UNPLAYABLE = 'This video cannot be played here. Try an MP4 (H.264) or WebM file.'

export async function openVideo(blob: Blob, opts: { element?: () => HTMLVideoElement; timeout?: number } = {}): Promise<VideoSource> {
  const { timeout = 10_000 } = opts
  const video = opts.element?.() ?? document.createElement('video')
  const url = URL.createObjectURL(blob)
  let open = true
  const close = () => {
    if (!open) return
    open = false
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
  /** One picture at a time: the element has a single position. */
  const at = <T>(t: number, take: () => T | Promise<T>): Promise<T> => {
    const job = queue.then(async () => {
      if (!open) throw new Error('Cancelled.')
      const to = Math.min(Math.max(0, t), Math.max(0, duration - 0.05))
      await until('seeked', () => { video.currentTime = to }, `The video stopped responding at ${clock(t)}.`, () => Math.abs(video.currentTime - to) < 0.2)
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

  return {
    duration, width, height, close,
    gray: (t, region) => at(t, () => {
      const { canvas, g } = draw(region, SAMPLE_WIDTH)
      const px = g.getImageData(0, 0, canvas.width, canvas.height).data
      const data = new Uint8Array(canvas.width * canvas.height)
      for (let i = 0, p = 0; i < data.length; i++, p += 4) data[i] = (px[p]! * 77 + px[p + 1]! * 150 + px[p + 2]! * 29) >> 8
      return { width: canvas.width, height: canvas.height, data }
    }),
    png: (t, region, rows) => at(t, async () => {
      const r = rows ? { ...region, y: region.y + rows.top * region.h, h: (rows.bottom - rows.top) * region.h } : region
      for (const edge of [2000, 1400, 1000]) {
        const { canvas } = draw(r, Infinity, edge)
        const png = await new Promise<Blob | null>(done => canvas.toBlob(done, 'image/png'))
        if (png && png.size <= MAX_IMAGE_BYTES) return { mime: 'image/png' as const, data: new Uint8Array(await png.arrayBuffer()) }
      }
      throw new Error(`The picture at ${clock(t)} could not be read.`)
    }),
    thumbnail: (t, region) => at(t, () => draw(region, 960).canvas.toDataURL('image/jpeg', 0.8)),
  }
}

/** Samples the video twice a second and returns the frames where the tab changes. */
export async function scan(src: VideoSource, o: {
  from: number; to: number; region: Region; signal: AbortSignal; onProgress(fraction: number): void
  /** a hint for the user about the result */
  onHint?(text: string): void
}): Promise<Kept[]> {
  const detector = createDetector()
  const steps = Math.max(0, Math.floor((o.to - o.from) / STEP + 1e-6))
  for (let i = 0; i <= steps; i++) {
    if (o.signal.aborted) throw new Error('Cancelled.')
    const t = o.from + i * STEP
    detector.push(t, await src.gray(t, o.region))
    o.onProgress((i + 1) / (steps + 1))
  }
  if (o.signal.aborted) throw new Error('Cancelled.')
  const kept = detector.finish()
  // a page that was filling in may have got its last notes between two samples
  for (const [i, k] of kept.entries()) {
    if (!k.grew || kept[i + 1]?.how === 'scroll') continue
    let best = await src.gray(k.t, o.region)
    for (let t = k.t + 0.1; t < k.t + STEP && t <= o.to; t += 0.1) {
      if (o.signal.aborted) throw new Error('Cancelled.')
      const g = await src.gray(t, o.region)
      if (isFuller(best, g)) { best = g; k.t = t }
    }
  }
  if (detector.restless()) o.onHint?.('The picture kept moving, so pages may be missing. Go back and draw a tighter box around the tab.')
  return kept
}
