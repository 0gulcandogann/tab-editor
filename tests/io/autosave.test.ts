import { AUTOSAVE_MS, debounce, idbAutosave, memoryAutosave } from '../../src/io/autosave'

test('memoryAutosave stores and loads text', async () => {
  const a = memoryAutosave()
  expect(await a.load()).toBeNull()
  await a.save('x')
  expect(await a.load()).toBe('x')
  expect(a.text).toBe('x')
})

test('idbAutosave without indexedDB: load is null and save does nothing', async () => {
  const a = idbAutosave(undefined)
  expect(await a.load()).toBeNull()
  await expect(a.save('x')).resolves.toBeUndefined()
})

test('debounce runs once after the quiet time; flush runs at once', () => {
  vi.useFakeTimers()
  const fn = vi.fn()
  const d = debounce(fn, AUTOSAVE_MS)
  d(); d(); d()
  vi.advanceTimersByTime(AUTOSAVE_MS - 1)
  expect(fn).not.toHaveBeenCalled()
  vi.advanceTimersByTime(1)
  expect(fn).toHaveBeenCalledTimes(1)
  d(); d.flush()
  expect(fn).toHaveBeenCalledTimes(2)
  d.flush()
  expect(fn).toHaveBeenCalledTimes(2) // nothing pending
  vi.useRealTimers()
})

/** A tiny IndexedDB stand-in: the first open fails, later ones work. */
function flakyIdb() {
  let opens = 0
  const data = new Map<string, unknown>()
  const req = (run: (r: any) => void) => { const r: any = {}; setTimeout(() => run(r), 0); return r }
  const db = {
    createObjectStore: () => {},
    transaction: () => {
      const tx: any = {
        objectStore: () => ({
          put: (v: unknown, k: string) => { data.set(k, v); setTimeout(() => tx.oncomplete?.(), 0) },
          get: (k: string) => req(r => { r.result = data.get(k); r.onsuccess?.() }),
        }),
      }
      return tx
    },
  }
  const factory = {
    open: () => req(r => {
      opens++
      if (opens === 1) { r.error = new Error('lost'); r.onerror?.() } else { r.result = db; r.onsuccess?.() }
    }),
  }
  return { factory: factory as unknown as IDBFactory, data, opens: () => opens }
}

test('idbAutosave reopens the database after a failure', async () => {
  const f = flakyIdb()
  const a = idbAutosave(f.factory)
  await expect(a.save('one')).rejects.toThrow('lost')
  await a.save('two')
  expect(f.data.get('current')).toBe('two')
  expect(await a.load()).toBe('two')
})
