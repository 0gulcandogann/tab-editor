import { createHistory, EVERY, memoryHistory, tooMany, type VersionInfo } from '../../src/io/history'

const HOUR = 3_600_000, DAY = 24 * HOUR
let time = 500 * DAY, n = 0
const box = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v) } } }
const make = (store = memoryHistory(), storage = box()) => ({ store, storage, h: createHistory(store, { storage, newId: () => `id${++n}`, now: () => time }) })

test('versions are kept while editing, not more often than every five minutes, and never twice the same', async () => {
  const { h } = make()
  await h.keep('a', 1, 'edit'); time += 1000; await h.keep('b', 2, 'edit')
  expect(await h.list()).toHaveLength(1)
  time += EVERY; await h.keep('b', 2, 'edit'); time += EVERY; await h.keep('b', 2, 'edit')
  expect((await h.list()).map(v => v.bars)).toEqual([2, 1])
  await h.keep('c', 3, 'save')
  const list = await h.list()
  expect(list.map(v => v.reason)).toEqual(['save', 'edit', 'edit'])
  expect((await h.get(list[0]!.id))!.text).toBe('c')
})
test('each song has its own versions; one that gets a file takes them along', async () => {
  const { h, store } = make()
  await h.keep('a', 1, 'edit')
  h.saved('C:/riff.tabe')
  expect(await h.list()).toHaveLength(1)
  h.opened('C:/other.tabe', 'x')
  expect(await h.list()).toEqual([])
  await h.keep('y', 1, 'before')
  h.saved('C:/copy.tabe') // saved as another file: the versions stay with the first
  expect(await h.list()).toEqual([])
  expect(await store.list('file:C:/other.tabe')).toHaveLength(1)
  h.opened('C:/riff.tabe', 'a')
  expect(await h.list()).toHaveLength(1)
})
test('after a restart an untitled song still finds its versions', async () => {
  const a = make(); await a.h.keep('a', 1, 'edit')
  const b = make(a.store, a.storage); b.h.resumed(null, 'a')
  expect(await b.h.list()).toHaveLength(1)
})
test('old versions get thinner: an hour in full, a day by the hour, then by the day', () => {
  const now = 1000 * DAY + 12 * HOUR, list: VersionInfo[] = Array.from({ length: 2000 }, (_, i) => ({ id: `${i}`, song: 's', at: now - i * 10 * 60_000, reason: 'edit', bars: 1 }))
  const gone = new Set(tooMany(list, now)), left = list.filter(v => !gone.has(v.id))
  expect(left.filter(v => now - v.at < HOUR)).toHaveLength(6)
  expect(left.filter(v => now - v.at >= HOUR && now - v.at < DAY).length).toBeGreaterThan(20)
  expect(left.length).toBeLessThanOrEqual(60)
  expect(left.some(v => now - v.at > 10 * DAY)).toBe(true)
})
test('a store that fails is only logged and does not stop the next one', async () => {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {}), store = memoryHistory(), put = store.put
  store.put = async () => { throw new Error('full') }
  const { h } = make(store)
  await h.keep('a', 1, 'save'); expect(warn).toHaveBeenCalled()
  store.put = put
  await h.keep('b', 1, 'save'); expect(await h.list()).toHaveLength(1)
})
test('leaving a song that was never saved to a file leaves nothing behind; a song in a file keeps its versions', async () => {
  const { h, store } = make(), untitled = h.song()
  await h.keep('a', 1, 'edit')
  h.opened('C:/riff.tabe', 'b'); await h.list()
  expect(await store.list(untitled)).toEqual([])
  await h.keep('c', 1, 'edit')
  h.opened(null, 'd'); await h.list()
  expect(await store.list('file:C:/riff.tabe')).toHaveLength(1)
})
