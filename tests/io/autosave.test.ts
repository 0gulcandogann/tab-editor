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
