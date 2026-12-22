import type { AiAccess, AiRequest } from '../../../src/plugins/api'
import { batches, createReader } from '../../../src/plugins/tabFromImage/video/reader'

/** Each image's first byte is its frame number; the fake AI echoes it as a fret. */
function setup(n: number, act: (req: AiRequest, call: number) => Promise<unknown> | undefined = () => undefined) {
  const calls: number[][] = []
  const ai = { status: async () => ({ ready: true, label: '', problem: null }), openSettings: () => {}, run: async (req: AiRequest) => {
    const ids = req.images.map(i => i.data[0]!)
    calls.push(ids)
    const special = act(req, calls.length)
    if (special) return special
    return answer(ids)
  } } as AiAccess
  const frames = Array.from({ length: n }, (_, i) => async () => ({ mime: 'image/png' as const, data: Uint8Array.of(i) }))
  return { calls, reader: createReader(ai, frames) }
}
const answer = (ids: number[], add = 0) => ({ frames: ids.map(i => ({ hasTab: true, readable: true, tuning: null, timeSignature: null, confidence: 'high', bars: [
  { left: 0, right: 1, cutLeft: false, cutRight: false, beats: [{ duration: '1/1', dotted: false, triplet: false, rest: false, palmMute: false, notes: [{ string: 1, fret: i + add, bend: 'none', techniques: [] }] }] }] })) })
const frets = (a: { bars: { beats: { notes: { fret: number }[] }[] }[] }[]) => a.map(f => f.bars[0]!.beats[0]!.notes[0]!.fret)
const go = () => ({ signal: new AbortController().signal, onProgress: () => {} })

test('nine frames make three requests, one after another, in order', async () => {
  const { reader, calls } = setup(9)
  expect(reader.requests).toBe(3)
  const seen: string[] = []
  expect(frets(await reader.run({ ...go(), onProgress: (d, t) => seen.push(`${d}/${t}`) }))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
  expect(calls).toEqual([[0, 1, 2, 3], [4, 5, 6, 7], [8]])
  expect(seen).toEqual(['0/3', '1/3', '2/3', '3/3'])
})

test('after a failure, run again sends only what is missing', async () => {
  const { reader, calls } = setup(9, (_r, call) => (call === 2 ? Promise.reject(new Error('Rate limited')) : undefined))
  await expect(reader.run(go())).rejects.toThrow('Rate limited')
  expect(calls).toHaveLength(2)
  expect(frets(await reader.run(go()))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
  expect(calls.slice(2)).toEqual([[4, 5, 6, 7], [8]])
})

test('an answer that arrives after Cancel is not kept, and nothing more is sent', async () => {
  const ctl = new AbortController()
  let release!: () => void
  const { reader, calls } = setup(8, (r, call) => (call === 1 ? new Promise(res => { release = () => res(answer(r.images.map(i => i.data[0]!), 10)) }) : undefined))
  const p = reader.run({ signal: ctl.signal, onProgress: () => {} })
  await new Promise(r => setTimeout(r, 5))
  ctl.abort()
  await expect(p).rejects.toThrow('Cancelled.')
  release()
  await new Promise(r => setTimeout(r, 5))
  expect(calls).toHaveLength(1)
  expect(frets(await reader.run(go()))).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
})

test('reread replaces one frame and leaves the others', async () => {
  const { reader, calls } = setup(6, (r, call) => (call === 3 ? Promise.resolve(answer(r.images.map(i => i.data[0]!), 10)) : undefined))
  await reader.run(go())
  expect(frets(await reader.reread(4, go().signal))).toEqual([0, 1, 2, 3, 14, 5])
  expect(calls.at(-1)).toEqual([4])
})

test('wide pictures hold more music, so only two go in one request', () => {
  expect(batches([true, true, true])).toEqual([[0, 1], [2]])
  expect(batches([false, false, true, false, false])).toEqual([[0, 1, 2], [3, 4]])
  expect(batches([false, false, false, false, false])).toEqual([[0, 1, 2, 3], [4]])
  expect(batches([])).toEqual([])
})
