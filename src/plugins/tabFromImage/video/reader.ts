/** Reads the kept frames, a few requests at the same time. Finished requests are kept for a retry. */
import type { AiAccess, AiImage } from '../../api'
import type { Gray } from './detect'
import { buildFramesPrompt, FRAMES_SCHEMA, parseFrames, type FrameAnswer } from './frames'

/** Pages in one request. The wait grows with what has to be written, so requests are small. */
const PAGES = 2
/** Requests at the same time; the desktop shell allows as many (MAX_RUNNING). */
const AT_ONCE = 5

/** Which frames go together: pages in pairs, a long picture alone. */
export function batches(wide: boolean[]): number[][] {
  const out: number[][] = []
  wide.forEach((w, i) => {
    const last = out[out.length - 1]
    if (last && !w && !wide[i - 1] && last.length < PAGES) last.push(i)
    else out.push([i])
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

/** A picture for the AI, and the same in grey for checking its answer. */
export type Picture = AiImage & { gray?: Gray }

export function createReader(ai: AiAccess, frames: (() => Promise<Picture>)[], wide: boolean[] = frames.map(() => false),
  check: (answer: FrameAnswer, picture: Gray) => FrameAnswer = a => a): Reader {
  const answers: (FrameAnswer | undefined)[] = frames.map(() => undefined)
  const groups = batches(wide)

  /** requests which the service may still be stopping after Cancel */
  const open = new Set<Promise<unknown>>()
  const stopped = (signal: AbortSignal) => Promise.race([Promise.all(open), new Promise<void>(r => {
    setTimeout(r, 4000)
    if (signal.aborted) r()
    else signal.addEventListener('abort', () => r(), { once: true })
  })])

  const ask = async (items: number[], signal: AbortSignal) => {
    const cancelled = new Promise<never>((_, reject) => {
      const stop = () => reject(new Error('Cancelled.'))
      if (signal.aborted) stop()
      else signal.addEventListener('abort', stop, { once: true })
    })
    cancelled.catch(() => {})
    const work = (async () => {
      const pictures: Picture[] = []
      for (const i of items) {
        pictures.push(await frames[i]!())
        if (signal.aborted) throw new Error('Cancelled.')
      }
      const images = pictures.map(({ mime, data }) => ({ mime, data }))
      const got = parseFrames(await ai.run({ prompt: buildFramesPrompt(items.length), images, schema: FRAMES_SCHEMA }, { signal }), items.length)
      return got.map((a, k) => (pictures[k]!.gray ? check(a, pictures[k]!.gray!) : a))
    })()
    const done: Promise<unknown> = work.catch(() => {}).then(() => open.delete(done))
    open.add(done)
    // the service may still answer after Cancel; that answer is dropped
    const got = await Promise.race([work, cancelled])
    items.forEach((i, k) => { answers[i] = got[k]! })
  }
  const all = () => answers.map(a => a!)

  return {
    requests: groups.length,
    async run({ signal, onProgress }) {
      await stopped(signal)
      const todo = groups.filter(items => items.some(i => !answers[i]))
      let done = groups.length - todo.length, failed = false
      let problem: unknown
      onProgress(done, groups.length)
      // each lane takes the next request; after a failure the running ones finish, and are kept
      await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        while (todo.length && !failed && !signal.aborted) {
          try {
            await ask(todo.shift()!, signal)
            onProgress(++done, groups.length)
          } catch (e) {
            if (!failed) { failed = true; problem = e }
          }
        }
      }))
      if (signal.aborted) throw new Error('Cancelled.')
      if (failed) throw problem
      return all()
    },
    async reread(item, signal) {
      await stopped(signal)
      await ask([item], signal)
      return all()
    },
  }
}
