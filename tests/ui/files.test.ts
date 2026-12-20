// @vitest-environment jsdom
import { mountApp } from '../../src/ui/app'
import { applyEdit } from '../../src/core/edits'
import { parseScore, serializeScore } from '../../src/core/format'
import { createScore, type Score } from '../../src/core/model'
import { memoryAutosave } from '../../src/io/autosave'
import type { FileIO, OpenedFile } from '../../src/io/files'

const flush = () => new Promise(r => setTimeout(r, 0))
const press = (key: string, mods: KeyboardEventInit = {}) =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }))

function fakeFiles(opts: { open?: OpenedFile | null; saveAs?: string | null } = {}) {
  const saved: { text: string; name: string; handle?: unknown }[] = []
  const handle = { name: 'h' } as unknown as FileSystemFileHandle
  const files: FileIO = {
    open: vi.fn(async () => opts.open ?? null),
    save: vi.fn(async (text: string, name: string, h?: FileSystemFileHandle) => {
      if (!h && opts.saveAs === null) return null
      const chosen = h ? name : (opts.saveAs ?? 'riff.tabe')
      saved.push({ text, name: chosen, handle: h })
      return { name: chosen, handle }
    }),
    download: vi.fn(),
  }
  return { files, saved, handle }
}

let current: { destroy(): void } | null = null
function mount(deps: Parameters<typeof mountApp>[1] = {}) {
  current?.destroy()
  document.body.innerHTML = ''
  localStorage.clear()
  const root = document.createElement('div')
  document.body.append(root)
  const app = mountApp(root, deps)
  current = app
  return { root, app }
}
afterEach(() => { current?.destroy(); current = null; vi.useRealTimers() })

const fileLabel = (root: HTMLElement) => root.querySelector('[data-action="file"]')!.textContent
const fretOn = (s: Score) => s.measures[0]!.voices[0]!.beats[0]!.notes[0]?.fret
function songWithFret(f: number) {
  const s = createScore()
  return applyEdit(s, { type: 'setNote', measureId: s.measures[0]!.id, beat: 0, string: 0, fret: f })
}

test('edits autosave the serialized score after the debounce', async () => {
  vi.useFakeTimers()
  const autosave = memoryAutosave()
  const { app } = mount({ autosave })
  press('5')
  expect(autosave.text).toBeNull()
  vi.advanceTimersByTime(300)
  await vi.runAllTimersAsync()
  expect(fretOn(parseScore(autosave.text!))).toBe(5)
  expect(app.store.get()).toEqual(parseScore(autosave.text!))
})

test('mounting with an initial score shows it as an unsaved untitled.tabe', () => {
  const { root, app } = mount({ initial: songWithFret(7) })
  expect(fretOn(app.store.get())).toBe(7)
  expect(fileLabel(root)).toBe('untitled.tabe •')
  expect(root.querySelector('svg.tab')!.textContent).toContain('7')
})

test('Ctrl+S saves, clears the dirty dot and reuses the handle the next time', async () => {
  const { files, saved, handle } = fakeFiles()
  const { root } = mount({ files })
  press('3')
  expect(fileLabel(root)).toBe('untitled.tabe •')
  press('s', { ctrlKey: true }); await flush()
  expect(fileLabel(root)).toBe('riff.tabe')
  expect(fretOn(parseScore(saved[0]!.text))).toBe(3)
  press('4'); press('s', { ctrlKey: true }); await flush()
  expect(saved[1]!.handle).toBe(handle)
  expect(fileLabel(root)).toBe('riff.tabe')
})

test('Ctrl+Shift+S always asks for a name', async () => {
  const { files, saved } = fakeFiles()
  mount({ files })
  press('S', { ctrlKey: true, shiftKey: true }); await flush()
  press('S', { ctrlKey: true, shiftKey: true }); await flush()
  expect(saved.map(x => x.handle)).toEqual([undefined, undefined])
})

test('Ctrl+O opens a file: new song, bar 1, Ctrl+Z does nothing', async () => {
  const { files } = fakeFiles({ open: { name: 'other.tabe', text: serializeScore(songWithFret(9)) } })
  const { root, app } = mount({ files, confirm: () => true })
  press('1'); press('ArrowRight'); press('ArrowRight')
  press('o', { ctrlKey: true }); await flush()
  expect(fretOn(app.store.get())).toBe(9)
  expect(fileLabel(root)).toBe('other.tabe')
  expect(root.querySelector('.status .pos')!.textContent).toMatch(/^bar 1 · beat 1/)
  press('z', { ctrlKey: true })
  expect(fretOn(app.store.get())).toBe(9)
})

test('opening a bad file shows an error toast and keeps the song and its history', async () => {
  const { files } = fakeFiles({ open: { name: 'bad.tabe', text: '{ nope' } })
  const autosave = memoryAutosave()
  const { root, app } = mount({ files, autosave, confirm: () => true })
  press('2')
  press('o', { ctrlKey: true }); await flush()
  expect(root.querySelector('.toast[role="alert"]')!.textContent).toMatch(/Could not open bad\.tabe: .*not valid JSON/)
  expect(fretOn(app.store.get())).toBe(2)
  expect(app.store.canUndo()).toBe(true)
  expect(fileLabel(root)).toBe('untitled.tabe •')
})

test('opening while dirty asks first; "cancel" keeps everything', async () => {
  const { files } = fakeFiles({ open: { name: 'other.tabe', text: serializeScore(songWithFret(9)) } })
  const confirm = vi.fn(() => false)
  const { app } = mount({ files, confirm })
  press('2')
  press('o', { ctrlKey: true }); await flush()
  expect(confirm).toHaveBeenCalledWith('Discard unsaved changes to untitled.tabe?')
  expect(files.open).not.toHaveBeenCalled()
  expect(fretOn(app.store.get())).toBe(2)
})

test('a cancelled picker changes nothing', async () => {
  const { files } = fakeFiles({ open: null, saveAs: null })
  const { root, app } = mount({ files, confirm: () => true })
  press('2')
  press('s', { ctrlKey: true }); await flush()
  press('o', { ctrlKey: true }); await flush()
  expect(files.open).toHaveBeenCalled()
  expect(fileLabel(root)).toBe('untitled.tabe •')
  expect(fretOn(app.store.get())).toBe(2)
  expect(root.querySelector('.toast')).toBeNull()
})

test('a failed save shows a toast', async () => {
  const { files } = fakeFiles()
  files.save = vi.fn(async () => { throw new Error('permission denied') })
  const { root } = mount({ files })
  press('s', { ctrlKey: true }); await flush()
  expect(root.querySelector('.toast[role="alert"]')!.textContent).toBe('Could not save: permission denied')
})

test('New resets to an empty song named untitled.tabe', async () => {
  const { files } = fakeFiles({ open: { name: 'other.tabe', text: serializeScore(songWithFret(9)) } })
  const { root, app } = mount({ files })
  press('o', { ctrlKey: true }); await flush()
  ;(root.querySelector('[data-action="file"]') as HTMLElement).click()
  ;(root.querySelector('.file-menu [data-op="new"]') as HTMLElement).click(); await flush()
  expect(fretOn(app.store.get())).toBeUndefined()
  expect(fileLabel(root)).toBe('untitled.tabe')
  expect(app.store.canUndo()).toBe(false)
})

test('Export → SVG downloads <name>.svg with the standalone markup', async () => {
  const { files } = fakeFiles()
  const { root } = mount({ files })
  press('s', { ctrlKey: true }); await flush() // named riff.tabe
  ;(root.querySelector('[data-action="export"]') as HTMLElement).click()
  ;(root.querySelector('.export-menu [data-op="svg"]') as HTMLElement).click(); await flush()
  const [blob, name] = (files.download as ReturnType<typeof vi.fn>).mock.calls[0]! as [Blob, string]
  expect(name).toBe('riff.svg')
  expect(blob.type).toBe('image/svg+xml')
  expect(await blob.text()).toContain('<title>tab.editor score</title>')
})

test('a restored song counts as unsaved: New asks first', async () => {
  const confirm = vi.fn(() => false)
  const { root, app } = mount({ initial: songWithFret(7), confirm })
  expect(fileLabel(root)).toBe('untitled.tabe •')
  ;(root.querySelector('[data-action="file"]') as HTMLElement).click()
  ;(root.querySelector('.file-menu [data-op="new"]') as HTMLElement).click(); await flush()
  expect(confirm).toHaveBeenCalled()
  expect(fretOn(app.store.get())).toBe(7)
})

test('a start-up notice is shown as a toast', () => {
  const { root } = mount({ notice: 'Your last session could not be restored.' })
  expect(root.querySelector('.toast[role="alert"]')!.textContent).toBe('Your last session could not be restored.')
})

test('a failing autosave shows one toast, not one per edit', async () => {
  vi.useFakeTimers()
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const autosave = { load: async () => null, save: () => Promise.reject(new Error('quota')), backup: async () => {} }
  const { root } = mount({ autosave })
  press('1'); await vi.advanceTimersByTimeAsync(400)
  expect(root.querySelector('.toast')!.textContent).toMatch(/Autosave isn't working/)
  root.querySelector('.toast')!.remove()
  press('2'); await vi.advanceTimersByTimeAsync(400)
  expect(root.querySelector('.toast')).toBeNull()
  warn.mockRestore()
})

test('an export whose write fails shows Could not export', async () => {
  const { files } = fakeFiles()
  files.download = vi.fn(async () => { throw new Error('disk full') })
  const { root } = mount({ files })
  ;(root.querySelector('[data-action="export"]') as HTMLElement).click()
  ;(root.querySelector('.export-menu [data-op="svg"]') as HTMLElement).click()
  await flush()
  expect(root.querySelector('.toast')!.textContent).toBe('Could not export: disk full')
})
