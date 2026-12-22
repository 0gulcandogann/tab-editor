/** Reads the kept frames, up to four per request, one request after another. Finished requests are kept for a retry. */
import type { AiAccess, AiImage } from '../../api'
import { buildFramesPrompt, FRAMES_SCHEMA, parseFrames, type FrameAnswer } from './frames'

const PER_REQUEST = 4

/** Which frames go together. A wide picture counts as two: a request must be done within the time limit. */
export function batches(wide: boolean[]): number[][] {
  const out: number[][] = []
  let load = PER_REQUEST
  wide.forEach((w, i) => {
    const size = w ? 2 : 1
    if (load + size > PER_REQUEST) { out.push([]); load = 0 }
    out[out.length - 1]!.push(i)
    load += size
  })
  return out
}

export interface Reader {
  requests: number
  /** every frame's answer, in order; skips what an earlier call has read */
  run(o: { signal: AbortSignal; onProgress(done: number, total: number): void }): Promise<FrameAnswer[]>
  /** reads one frame again */
  reread(item: number, signal: AbortSignal): Promise<FrameAnswer[]>
}

export function createReader(ai: AiAccess, frames: (() => Promise<AiImage>)[], wide: boolean[] = frames.map(() => false)): Reader {
  const answers: (FrameAnswer | undefined)[] = frames.map(() => undefined)
  const groups = batches(wide)

  /** the last request, which the service may still be stopping after Cancel */
  let last: Promise<unknown> = Promise.resolve()

  const ask = async (items: number[], signal: AbortSignal) => {
    const cancelled = new Promise<never>((_, reject) => {
      const stop = () => reject(new Error('Cancelled.'))
      if (signal.aborted) stop()
      else signal.addEventListener('abort', stop, { once: true })
    })
    cancelled.catch(() => {})
    const before = Promise.race([last, new Promise(r => setTimeout(r, 4000))])
    const work = (async () => {
      await before // the service takes one request at a time
      if (signal.aborted) throw new Error('Cancelled.')
      const images: AiImage[] = []
      for (const i of items) {
        images.push(await frames[i]!())
        if (signal.aborted) throw new Error('Cancelled.')
      }
      return parseFrames(await ai.run({ prompt: buildFramesPrompt(items.length), images, schema: FRAMES_SCHEMA }, { signal }), items.length)
    })()
    last = work.catch(() => {})
    // the service may still answer after Cancel; that answer is dropped
    const got = await Promise.race([work, cancelled])
    items.forEach((i, k) => { answers[i] = got[k]! })
  }
  const all = () => answers.map(a => a!)

  return {
    requests: groups.length,
    async run({ signal, onProgress }) {
      let done = 0
      onProgress(done, groups.length)
      for (const items of groups) {
        if (items.some(i => !answers[i])) await ask(items, signal)
        onProgress(++done, groups.length)
      }
      return all()
    },
    async reread(item, signal) {
      await ask([item], signal)
      return all()
    },
  }
}
