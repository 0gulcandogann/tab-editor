import { asText } from '../asText'
import type { AiAccess, AiRequest } from '../../../src/plugins/api'
import { batches, createReader } from '../../../src/plugins/tabFromImage/video/reader'

/** Each image's first byte is its frame number; the fake AI echoes it as a fret. */
function setup(n: number, act: (req: AiRequest, call: number) => Promise<unknown> | undefined = () => undefined) {
  const calls: number[][] = []
  const ai = { status: async () => ({ ready: true, label: '', problem: null }), openSettings: () => {}, run: async (req: AiRequest) => {
    const ids = req.images.map(i => i.data[0]!)
    calls.push(ids)
    const special = act(req, calls.length)
    if (special) return special.then(asText)
    return asText(answer(ids))
  } } as AiAccess
  const frames = Array.from({ length: n }, (_, i) => async () => ({ mime: 'image/png' as const, data: Uint8Array.of(i) }))
  return { calls, reader: createReader(ai, frames) }
}
const answer = (ids: number[], add = 0) => ({ frames: ids.map(i => ({ hasTab: true, readable: true, tuning: null, timeSignature: null, confidence: 'high', bars: [
  { left: 0, right: 1, cutLeft: false, cutRight: false, beats: [{ duration: '1/1', dotted: false, triplet: false, rest: false, palmMute: false, notes: [{ string: 1, fret: i + add, bend: 'none', techniques: [] }] }] }] })) })
const frets = (a: { bars: { beats: { notes: { fret: number }[] }[] }[] }[]) => a.map(f => f.bars[0]!.beats[0]!.notes[0]!.fret)
const go = () => ({ signal: new AbortController().signal, onProgress: () => {} })

test('nine frames make five requests; all at the same time, the answers keep their order', async () => {
  let running = 0, most = 0
  const { reader, calls } = setup(9, r => { running++; most = Math.max(most, running); return new Promise(res => setTimeout(() => { running--; res(answer(r.images.map(i => i.data[0]!))) }, 9 - r.images[0]!.data[0]!)) })
  expect(reader.requests).toBe(5)
  const seen: string[] = []
  expect(frets(await reader.run({ ...go(), onProgress: (d, t) => seen.push(`${d}/${t}`) }))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8])
  expect(calls.map(c => c.join()).sort()).toEqual(['0,1', '2,3', '4,5', '6,7', '8'])
  expect(most).toBe(5)
  expect(seen).toEqual(['0/5', '1/5', '2/5', '3/5', '4/5', '5/5'])
})

test('each answer is checked against its own picture, and the picture stays here', async () => {
  const sent: AiRequest[] = [], pictures = [0, 1, 2].map(i => ({ width: i + 1, height: 1, data: new Uint8Array(i + 1) }))
  const ai = { run: async (req: AiRequest) => { sent.push(req); return asText(answer(req.images.map(i => i.data[0]!))) } } as unknown as AiAccess
  const reader = createReader(ai, pictures.map((gray, i) => async () => ({ mime: 'image/png' as const, data: Uint8Array.of(i), gray })), undefined,
    (a, gray) => ({ ...a, bars: [...a.bars, ...Array(gray.width).fill(a.bars[0])] }))
  expect((await reader.run(go())).map(a => a.bars.length)).toEqual([2, 3, 4])
  expect(sent.flatMap(r => r.images.map(i => Object.keys(i)))).toEqual([['mime', 'data'], ['mime', 'data'], ['mime', 'data']])
})

test('when one request fails the others still finish, and run again sends only what is missing', async () => {
  const { reader, calls } = setup(8, (_r, call) => (call === 2 ? Promise.reject(new Error('Rate limited')) : undefined))
  await expect(reader.run(go())).rejects.toThrow('Rate limited')
  expect(calls).toHaveLength(4)
  expect(frets(await reader.run(go()))).toEqual([0, 1, 2, 3, 4, 5, 6, 7])
  expect(calls.slice(4)).toEqual([[2, 3]])
})

test('at most five run at once, and after a failure nothing new is started', async () => {
  const { reader, calls } = setup(16, (_r, call) => (call === 1 ? Promise.reject(new Error('Limit reached')) : new Promise(res => setTimeout(() => res(answer(_r.images.map(i => i.data[0]!))), 5))))
  await expect(reader.run(go())).rejects.toThrow('Limit reached')
  expect(calls).toHaveLength(5)
})

test('answers that arrive after Cancel are not kept, and nothing more is sent', async () => {
  const ctl = new AbortController()
  const release: (() => void)[] = []
  const { reader, calls } = setup(12, (r, call) => (call <= 5 ? new Promise(res => { release.push(() => res(answer(r.images.map(i => i.data[0]!), 10))) }) : undefined))
  const p = reader.run({ signal: ctl.signal, onProgress: () => {} })
  await new Promise(r => setTimeout(r, 5))
  ctl.abort()
  await expect(p).rejects.toThrow('Cancelled.')
  release.forEach(f => f())
  await new Promise(r => setTimeout(r, 5))
  expect(calls).toHaveLength(5)
  expect(frets(await reader.run(go()))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11])
})

test('reread replaces one frame and leaves the others', async () => {
  const { reader, calls } = setup(6, (r, call) => (call === 4 ? Promise.resolve(answer(r.images.map(i => i.data[0]!), 10)) : undefined))
  await reader.run(go())
  expect(frets(await reader.reread(4, go().signal))).toEqual([0, 1, 2, 3, 14, 5])
  expect(calls.at(-1)).toEqual([4])
})

test('a long picture goes alone, pages go in pairs', () => {
  expect(batches([true, true, true])).toEqual([[0], [1], [2]])
  expect(batches([false, false, true, false, false])).toEqual([[0, 1], [2], [3, 4]])
  expect(batches([false, false, false])).toEqual([[0, 1], [2]])
  expect(batches([])).toEqual([])
})

test('Cancel after a cancel and a retry takes effect at once', async () => {
  const { reader } = setup(2, () => new Promise(() => {}))
  const first = new AbortController(), a = reader.run({ ...go(), signal: first.signal })
  setTimeout(() => first.abort(), 5)
  await expect(a).rejects.toThrow('Cancelled.')
  const second = new AbortController(), t = Date.now(), b = reader.run({ ...go(), signal: second.signal })
  setTimeout(() => second.abort(), 20)
  await expect(b).rejects.toThrow('Cancelled.')
  expect(Date.now() - t).toBeLessThan(1000)
})
