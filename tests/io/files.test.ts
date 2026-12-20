// @vitest-environment jsdom
import { browserFileIO } from '../../src/io/files'

const abort = () => Object.assign(new Error('cancelled'), { name: 'AbortError' })
function fsaWindow(opts: { cancel?: boolean } = {}) {
  const written: string[] = []
  const handle = {
    name: 'riff.tabe',
    createWritable: async () => ({ write: async (t: string) => { written.push(t) }, close: async () => {} }),
    getFile: async () => new File(['{"a":1}'], 'riff.tabe'),
  }
  const win = {
    document,
    URL,
    showSaveFilePicker: vi.fn(async () => { if (opts.cancel) throw abort(); return handle }),
    showOpenFilePicker: vi.fn(async () => { if (opts.cancel) throw abort(); return [handle] }),
  } as unknown as Window
  return { win, written, handle }
}

test('save with the File System Access API writes the text and returns the chosen name', async () => {
  const { win, written, handle } = fsaWindow()
  const r = await browserFileIO(win).save('TEXT', 'untitled.tabe')
  expect(written).toEqual(['TEXT'])
  expect(r).toEqual({ name: 'riff.tabe', handle })
})

test('open with the File System Access API reads the file', async () => {
  const { win, handle } = fsaWindow()
  expect(await browserFileIO(win).open()).toEqual({ name: 'riff.tabe', text: '{"a":1}', handle })
})

test('a cancelled picker (AbortError) returns null for open and save', async () => {
  const { win } = fsaWindow({ cancel: true })
  expect(await browserFileIO(win).open()).toBeNull()
  expect(await browserFileIO(win).save('T', 'a.tabe')).toBeNull()
})

test('save with a handle writes without asking', async () => {
  const { win, written, handle } = fsaWindow()
  await browserFileIO(win).save('AGAIN', 'riff.tabe', handle as unknown as FileSystemFileHandle)
  expect(written).toEqual(['AGAIN'])
  expect((win as any).showSaveFilePicker).not.toHaveBeenCalled()
})

test('fallback save downloads a .tabe file', async () => {
  const createObjectURL = vi.fn(() => 'blob:x')
  const revokeObjectURL = vi.fn()
  const win = { document, URL: { createObjectURL, revokeObjectURL } } as unknown as Window
  const clicks: HTMLAnchorElement[] = []
  const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { clicks.push(this) })
  const r = await browserFileIO(win).save('T', 'song')
  expect(r).toEqual({ name: 'song.tabe' })
  expect(clicks[0]!.download).toBe('song.tabe')
  expect(clicks[0]!.href).toBe('blob:x')
  spy.mockRestore()
})
