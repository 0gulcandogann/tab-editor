import { serializeScore } from '../../src/core/format'
import { createScore } from '../../src/core/model'
import { memoryAutosave, type Autosave } from '../../src/io/autosave'
import { restoreSession } from '../../src/io/restore'

test('a good autosave comes back', async () => {
  const s = createScore()
  expect((await restoreSession(memoryAutosave(serializeScore(s)))).initial).toEqual(s)
})

test('nothing saved: a new song, no notice', async () => {
  expect(await restoreSession(memoryAutosave())).toEqual({})
})

test('a corrupt autosave is kept as a backup and reported', async () => {
  const a = memoryAutosave('{ broken')
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const r = await restoreSession(a)
  expect(r.initial).toBeUndefined()
  expect(r.notice).toMatch(/could not be restored/)
  expect(a.backupText).toBe('{ broken')
  expect(warn).toHaveBeenCalledTimes(1)
  warn.mockRestore()
})

test('an unreadable autosave (load rejects) falls back with a notice', async () => {
  const a: Autosave = { load: () => Promise.reject(new Error('lost')), save: async () => {}, backup: async () => {} }
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const r = await restoreSession(a)
  expect(r.initial).toBeUndefined()
  expect(r.notice).toBeDefined()
  warn.mockRestore()
})
