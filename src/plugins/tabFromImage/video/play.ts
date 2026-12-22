/**
 * Goes through a video by playing it fast instead of seeking from moment to moment, which takes
 * several times longer. Where the browser drops pictures it slows down and fetches the missed ones.
 */
type Frames = HTMLVideoElement & { requestVideoFrameCallback?(cb: (now: number, meta: { mediaTime: number }) => void): number; cancelVideoFrameCallback?(id: number): void }

/** Speeds to try, fastest first. */
const RATES = [8, 4, 2]
/** Without a new picture for this long the video is not playing: hidden window, end of a broken file. */
const SILENT_MS = 1500

export const canPlayThrough = (v: HTMLVideoElement): boolean => typeof (v as Frames).requestVideoFrameCallback === 'function'

/**
 * Calls `onFrame` for a picture about every `step` seconds, in order, with the time it belongs to.
 * Resolves with the time up to which it got; the caller goes on from there by seeking.
 */
export async function playThrough(video: HTMLVideoElement, o: {
  from: number; to: number; step: number; signal: AbortSignal
  /** shows the picture of a time, by seeking */
  seek(t: number): Promise<void>
  onFrame(t: number): void
}): Promise<number> {
  const v = video as Frames
  let last = o.from, rate = 0
  await o.seek(o.from)
  o.onFrame(o.from)
  while (last < o.to - 1e-3) {
    if (o.signal.aborted) throw new Error('Cancelled.')
    const got = await stretch(v, { ...o, last, rate: RATES[rate]! })
    last = got.last
    if (got.why === 'done') break
    if (got.why === 'silent') return last
    // pictures were dropped: fetch them, then play on more slowly
    for (let t = last + o.step; t < got.at! - o.step * 0.5; t += o.step) {
      if (o.signal.aborted) throw new Error('Cancelled.')
      await o.seek(t)
      o.onFrame(t)
      last = t
    }
    rate = Math.min(rate + 1, RATES.length - 1)
    await o.seek(last)
  }
  if (o.to - last > o.step * 0.2) {
    await o.seek(o.to)
    o.onFrame(o.to)
  }
  return o.to
}

function stretch(v: Frames, o: { to: number; step: number; signal: AbortSignal; last: number; rate: number; onFrame(t: number): void }): Promise<{ last: number; why: 'done' | 'silent' | 'gap'; at?: number }> {
  return new Promise((resolve, reject) => {
    let last = o.last, id = 0, timer: ReturnType<typeof setTimeout>
    const finish = (act: () => void) => {
      clearTimeout(timer)
      v.cancelVideoFrameCallback?.(id)
      v.removeEventListener('ended', ended)
      o.signal.removeEventListener('abort', abort)
      v.pause()
      act()
    }
    const end = (why: 'done' | 'silent' | 'gap', at?: number) => finish(() => resolve({ last, why, at }))
    /** at the end; when the pictures had stopped before it, what is missing is fetched like dropped ones */
    const done = () => (o.to - last > o.step * 1.5 ? end('gap', o.to) : end('done'))
    const ended = () => done()
    const abort = () => finish(() => reject(new Error('Cancelled.')))
    const wait = () => { clearTimeout(timer); timer = setTimeout(() => end('silent'), SILENT_MS) }
    const next = () => { id = v.requestVideoFrameCallback!((_now, { mediaTime: t }) => {
      if (t >= o.to) { done(); return }
      // a step and a half without a picture: something was left out
      if (t - last > o.step * 1.5) { end('gap', t); return }
      if (t - last >= o.step - 1e-3) { last = t; o.onFrame(t) }
      wait()
      next()
    }) }
    v.addEventListener('ended', ended, { once: true })
    o.signal.addEventListener('abort', abort, { once: true })
    v.playbackRate = o.rate
    wait()
    next()
    v.play().catch(() => end('silent'))
  })
}
