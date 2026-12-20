// @vitest-environment jsdom
import { mountApp, type DesktopHooks } from '../../src/ui/app'
import { serializeScore } from '../../src/core/format'
import { createScore, type Score } from '../../src/core/model'
import type { FileIO } from '../../src/io/files'
import type { Plugin } from '../../src/plugins/api'

const flush = () => new Promise(r => setTimeout(r, 0))
const press = (key: string, mods: KeyboardEventInit = {}) =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }))

function fakeDesktop() {
  const titles: string[] = []
  let onClose: (() => boolean | Promise<boolean>) | undefined
  const desktop: DesktopHooks = {
    setTitle: t => { titles.push(t) },
    onCloseRequested: fn => { onClose = fn },
  }
  return { desktop, titles, close: () => onClose!() }
}
const files: FileIO = {
  open: async () => null,
  save: async (_t, name, h) => ({ name: h ? name : 'riff.tabe', handle: { path: 'C:\\riff.tabe' } }),
  download: () => {},
}
let current: { destroy(): void } | null = null
function mount(deps: Parameters<typeof mountApp>[1]) {
  current?.destroy()
  document.body.innerHTML = ''
  localStorage.clear()
  const root = document.createElement('div')
  document.body.append(root)
  const app = mountApp(root, { files, ...deps })
  current = app
  return { root, app }
}
afterEach(() => { current?.destroy(); current = null })
const fretOn = (s: Score) => s.measures[0]!.voices[0]!.beats[0]!.notes[0]?.fret
function songWithFret(f: number) {
  const s = createScore()
  s.measures[0]!.voices[0]!.beats[0] = { id: 'b', rest: false, duration: { value: 4, dots: 0 }, notes: [{ string: 0, fret: f }] }
  return s
}

test('the title follows the file name and the unsaved dot', async () => {
  const d = fakeDesktop()
  mount({ desktop: d.desktop })
  expect(d.titles.at(-1)).toBe('untitled.tabe — tab.editor')
  press('1')
  expect(d.titles.at(-1)).toBe('untitled.tabe • — tab.editor')
  press('s', { ctrlKey: true }); await flush()
  expect(d.titles.at(-1)).toBe('riff.tabe — tab.editor')
  const n = d.titles.length
  press('ArrowDown') // moving does not change the title: no repeat call
  expect(d.titles.length).toBe(n)
})

test('closing with unsaved changes asks; cancel keeps it open; clean closes at once', async () => {
  const d = fakeDesktop()
  let answer = false
  const confirm = vi.fn(() => answer)
  mount({ desktop: d.desktop, confirm })
  expect(await d.close()).toBe(true)
  expect(confirm).not.toHaveBeenCalled()
  press('3')
  expect(await d.close()).toBe(false)
  expect(confirm).toHaveBeenCalledWith('Discard unsaved changes to untitled.tabe?')
  answer = true
  expect(await d.close()).toBe(true)
  press('s', { ctrlKey: true }); await flush()
  confirm.mockClear()
  expect(await d.close()).toBe(true)
  expect(confirm).not.toHaveBeenCalled()
})

test('openText opens a .tabe or an imported file like Open… does, and a bad one keeps the song', async () => {
  const importer: Plugin = { id: 'imp', name: 'Imp', version: '1', activate: ctx => ctx.importers.register({ id: 'imp.t', title: 'T', extensions: ['.txt'], import: () => songWithFret(4) }) }
  const { root, app } = mount({ initial: songWithFret(9), plugins: [importer] })
  await app.ready
  const label = () => root.querySelector('[data-action="file"]')!.textContent
  await app.openText('bad.tabe', '{ nope', { path: 'C:\\bad.tabe' })
  expect(root.querySelector('.toast')!.textContent).toMatch(/^Could not open bad\.tabe/)
  expect(fretOn(app.store.get())).toBe(9)
  await app.openText('song.tabe', serializeScore(songWithFret(2)), { path: 'C:\\song.tabe' })
  expect(fretOn(app.store.get())).toBe(2)
  expect(label()).toBe('song.tabe')
  expect(app.store.canUndo()).toBe(false)
  await app.openText('riff.txt', 'anything', { path: 'C:\\riff.txt' })
  expect(fretOn(app.store.get())).toBe(4)
  expect(label()).toBe('riff.tabe •')
})

test('notify shows a message', () => {
  const { root, app } = mount({})
  app.notify('Could not open x.tabe: gone')
  expect(root.querySelector('.toast')!.textContent).toBe('Could not open x.tabe: gone')
})

test('a restored song that was saved to a file opens clean under its name, and Ctrl+S writes there', async () => {
  const d = fakeDesktop()
  const confirm = vi.fn(() => false)
  const save = vi.fn(async (_t: string, name: string, h?: unknown) => ({ name, handle: h as { path: string } }))
  const { root } = mount({ initial: songWithFret(5), lastFile: { name: 'riff.tabe', handle: { path: 'C:\\riff.tabe' }, dirty: false }, desktop: d.desktop, confirm, files: { ...files, save } })
  expect(root.querySelector('[data-action="file"]')!.textContent).toBe('riff.tabe')
  expect(await d.close()).toBe(true)
  expect(confirm).not.toHaveBeenCalled()
  press('s', { ctrlKey: true }); await flush()
  expect(save).toHaveBeenCalledWith(expect.any(String), 'riff.tabe', { path: 'C:\\riff.tabe' })
})

test('a restored song with unsaved edits keeps its file but still counts as unsaved', async () => {
  const d = fakeDesktop()
  const { root } = mount({ initial: songWithFret(5), lastFile: { name: 'riff.tabe', handle: { path: 'C:\\riff.tabe' }, dirty: true }, desktop: d.desktop, confirm: () => false })
  expect(root.querySelector('[data-action="file"]')!.textContent).toBe('riff.tabe •')
  expect(await d.close()).toBe(false)
})

test('the file state is reported whenever the name, file or saved state changes', async () => {
  const onFileState = vi.fn()
  mount({ onFileState })
  expect(onFileState).toHaveBeenLastCalledWith({ name: 'untitled.tabe', handle: undefined, dirty: false })
  press('1')
  expect(onFileState).toHaveBeenLastCalledWith({ name: 'untitled.tabe', handle: undefined, dirty: true })
  const n = onFileState.mock.calls.length
  press('ArrowDown')
  expect(onFileState.mock.calls.length).toBe(n)
  press('s', { ctrlKey: true }); await flush()
  expect(onFileState).toHaveBeenLastCalledWith({ name: 'riff.tabe', handle: { path: 'C:\\riff.tabe' }, dirty: false })
})

test('openText with ask asks before replacing unsaved work', async () => {
  let answer = false
  const { app } = mount({ initial: songWithFret(9), confirm: () => answer })
  await app.openText('song.tabe', serializeScore(songWithFret(2)), { path: 'C:\\song.tabe' }, { ask: true })
  expect(fretOn(app.store.get())).toBe(9)
  answer = true
  await app.openText('song.tabe', serializeScore(songWithFret(2)), { path: 'C:\\song.tabe' }, { ask: true })
  expect(fretOn(app.store.get())).toBe(2)
})
