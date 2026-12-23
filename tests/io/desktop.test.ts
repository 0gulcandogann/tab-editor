import { desktopFileIO, fileMemory, initialFile, isDesktop, type TauriBridge } from '../../src/io/desktop'

function fakeBridge(opts: { open?: string | null; save?: string | null; files?: Record<string, string>; failWrite?: string } = {}) {
  const written: Record<string, unknown> = {}
  const bridge: TauriBridge = {
    open: vi.fn(async () => opts.open ?? null),
    save: vi.fn(async () => opts.save ?? null),
    invoke: vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => {
      const path = args.path as string
      if (cmd === 'read_text') {
        const t = opts.files?.[path]
        if (t === undefined) throw 'The system cannot find the file specified. (os error 2)'
        return t
      }
      if (cmd === 'write_text' || cmd === 'write_bytes') {
        if (opts.failWrite) throw opts.failWrite
        written[path] = cmd === 'write_text' ? args.text : args.bytes
        return undefined
      }
      return null
    }) as TauriBridge['invoke'],
  }
  return { bridge, written }
}

test('open reads the chosen path and returns its name and path', async () => {
  const { bridge } = fakeBridge({ open: 'C:\\songs\\riff.tabe', files: { 'C:\\songs\\riff.tabe': '{"x":1}' } })
  expect(await desktopFileIO(bridge).open()).toEqual({ name: 'riff.tabe', text: '{"x":1}', handle: { path: 'C:\\songs\\riff.tabe' } })
})

test('open offers .tabe plus importer extensions without dots', async () => {
  const { bridge } = fakeBridge()
  await desktopFileIO(bridge).open(['.txt', '.gp'])
  expect(bridge.open).toHaveBeenCalledWith({ filters: [
    { name: 'tab.editor song', extensions: ['tabe'] },
    { name: 'Songs from plugins', extensions: ['txt', 'gp'] },
  ] })
  await desktopFileIO(bridge).open()
  expect(bridge.open).toHaveBeenLastCalledWith({ filters: [{ name: 'tab.editor song', extensions: ['tabe'] }] })
})

test('a cancelled open, save or export dialog returns null / does nothing', async () => {
  const { bridge, written } = fakeBridge()
  const io = desktopFileIO(bridge)
  expect(await io.open()).toBeNull()
  expect(await io.save('{}', 'riff.tabe')).toBeNull()
  await io.download(new Blob(['x']), 'riff.png')
  expect(written).toEqual({})
  expect(bridge.invoke).not.toHaveBeenCalled()
})

test('save with a path writes directly; without one it asks with name.tabe', async () => {
  const { bridge, written } = fakeBridge({ save: 'D:/music/new song.tabe' })
  const io = desktopFileIO(bridge)
  expect(await io.save('A', 'x.tabe', { path: 'C:\\a\\x.tabe' })).toEqual({ name: 'x.tabe', handle: { path: 'C:\\a\\x.tabe' } })
  expect(bridge.save).not.toHaveBeenCalled()
  expect(await io.save('B', 'untitled')).toEqual({ name: 'new song.tabe', handle: { path: 'D:/music/new song.tabe' } })
  expect(bridge.save).toHaveBeenCalledWith({ defaultPath: 'untitled.tabe', filters: [{ name: 'tab.editor song', extensions: ['tabe'] }] })
  expect(written).toEqual({ 'C:\\a\\x.tabe': 'A', 'D:/music/new song.tabe': 'B' })
})

test('a place that is not known to be chosen any more is asked for once, starting there', async () => {
  const { bridge, written } = fakeBridge({ save: 'C:\\a\\x.tabe' }), real = bridge.invoke
  let first = true
  bridge.invoke = vi.fn(async (cmd: string, args: Record<string, unknown> = {}) => { if (first) { first = false; throw 'not-chosen' } return real(cmd as 'write_text', args) }) as TauriBridge['invoke']
  expect(await desktopFileIO(bridge).save('A', 'x.tabe', { path: 'C:\\a\\x.tabe' })).toEqual({ name: 'x.tabe', handle: { path: 'C:\\a\\x.tabe' } })
  expect(bridge.save).toHaveBeenCalledWith({ defaultPath: 'C:\\a\\x.tabe', filters: [{ name: 'tab.editor song', extensions: ['tabe'] }] })
  expect(written).toEqual({ 'C:\\a\\x.tabe': 'A' })
})

test('a failed write or read rejects with the system message, so the app shows Could not save', async () => {
  const { bridge } = fakeBridge({ failWrite: 'Access is denied. (os error 5)' })
  await expect(desktopFileIO(bridge).save('A', 'x.tabe', { path: 'C:\\ro.tabe' })).rejects.toThrow('Access is denied. (os error 5)')
  const r = fakeBridge({ open: 'C:\\gone.tabe' })
  await expect(desktopFileIO(r.bridge).open()).rejects.toThrow(/cannot find the file/)
})

test('download asks for a path with the file extension and writes the bytes', async () => {
  const { bridge, written } = fakeBridge({ save: 'C:\\out\\riff.png' })
  await desktopFileIO(bridge).download(new Blob([new Uint8Array([1, 2, 250])]), 'riff.png')
  expect(bridge.save).toHaveBeenCalledWith({ defaultPath: 'riff.png', filters: [{ name: 'PNG file', extensions: ['png'] }] })
  expect(written['C:\\out\\riff.png']).toEqual([1, 2, 250])
})

test('isDesktop is false in the browser and true inside Tauri', () => {
  expect(isDesktop({} as Window)).toBe(false)
  expect(isDesktop({ __TAURI_INTERNALS__: {} } as unknown as Window)).toBe(true)
})

test('initialFile reads the start-up path; no path gives null; a read error rejects with the name', async () => {
  const withFile = fakeBridge({ files: { 'C:\\songs\\riff.tabe': 'TEXT' } })
  ;(withFile.bridge.invoke as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => 'C:\\songs\\riff.tabe')
  expect(await initialFile(withFile.bridge)).toEqual({ name: 'riff.tabe', text: 'TEXT', handle: { path: 'C:\\songs\\riff.tabe' } })
  const none = fakeBridge()
  expect(await initialFile(none.bridge)).toBeNull()
  const gone = fakeBridge()
  ;(gone.bridge.invoke as ReturnType<typeof vi.fn>).mockImplementationOnce(async () => 'C:\\gone.tabe')
  await expect(initialFile(gone.bridge)).rejects.toThrow(/^Could not open gone\.tabe: .*cannot find/)
})

test('fileMemory remembers a song saved to a path and forgets one that is not in a file', () => {
  const data = new Map<string, string>()
  const storage = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => { data.set(k, v) }, removeItem: (k: string) => { data.delete(k) } }
  const mem = fileMemory(storage)
  expect(mem.last()).toBeUndefined()
  mem.remember({ name: 'riff.tabe', handle: { path: 'C:\\riff.tabe' }, dirty: true })
  expect(fileMemory(storage).last()).toEqual({ name: 'riff.tabe', handle: { path: 'C:\\riff.tabe' }, dirty: true })
  mem.remember({ name: 'untitled.tabe', handle: undefined, dirty: true })
  expect(mem.last()).toBeUndefined()
  data.set('tab-editor.file', '{ not json')
  expect(mem.last()).toBeUndefined()
  data.set('tab-editor.file', JSON.stringify({ name: 3, path: 'x' }))
  expect(mem.last()).toBeUndefined()
})
