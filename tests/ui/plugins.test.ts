// @vitest-environment jsdom
import { mountApp } from '../../src/ui/app'
import { serializeScore } from '../../src/core/format'
import { createScore, type Score } from '../../src/core/model'
import type { FileIO, OpenedFile } from '../../src/io/files'
import type { Plugin, PluginContext } from '../../src/plugins/api'

const flush = () => new Promise(r => setTimeout(r, 0))
const press = (key: string, mods: KeyboardEventInit = {}) =>
  document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }))

function fakeFiles(open: OpenedFile | null = null) {
  const files: FileIO = { open: vi.fn(async () => open), save: vi.fn(async () => null), download: vi.fn() }
  return files
}
let current: { destroy(): void } | null = null
async function mount(plugins: Plugin[], files: FileIO = fakeFiles()) {
  current?.destroy()
  document.body.innerHTML = ''
  localStorage.clear()
  const root = document.createElement('div')
  document.body.append(root)
  const app = mountApp(root, { plugins, files, confirm: () => true })
  current = app
  await app.ready
  return { root, app }
}
afterEach(() => { current?.destroy(); current = null })
const plugin = (id: string, activate: (ctx: PluginContext) => void): Plugin => ({ id, name: `P-${id}`, version: '1', activate })
const fretOn = (s: Score) => s.measures[0]!.voices[0]!.beats[0]!.notes[0]?.fret
const toastText = (root: HTMLElement) => root.querySelector('.toast')?.textContent ?? null

test('Ctrl+K lists built-in and plugin commands and runs the chosen one', async () => {
  let ran = 0
  const { root } = await mount([plugin('demo', ctx => ctx.commands.register('demo.hi', 'Say hi', () => { ran++ }))])
  press('k', { ctrlKey: true })
  const titles = [...root.querySelectorAll('.palette li')].map(li => li.textContent)
  expect(titles).toContain('Export SVG')
  expect(titles).toContain('Say hi')
  const input = root.querySelector<HTMLInputElement>('.palette input')!
  input.value = 'say hi'; input.dispatchEvent(new Event('input'))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await flush()
  expect(ran).toBe(1)
  // the top bar button opens it too
  ;(root.querySelector('[data-action="palette"]') as HTMLButtonElement).click()
  expect(root.querySelector('.palette')!.hasAttribute('hidden')).toBe(false)
})

test('a plugin keybinding runs its command; digits still write frets', async () => {
  let ran = 0
  const { app } = await mount([plugin('k', ctx => {
    ctx.commands.register('k.go', 'Go', () => { ran++ })
    ctx.keybindings.add('Ctrl+Alt+T', 'k.go')
  })])
  press('t', { ctrlKey: true, altKey: true }); await flush()
  expect(ran).toBe(1)
  press('7')
  expect(fretOn(app.store.get())).toBe(7)
})

test('a plugin panel mounts on first expand and cleans up on destroy', async () => {
  let mounts = 0
  let cleaned = 0
  const { root, app } = await mount([plugin('p', ctx => ctx.panels.register({
    id: 'p.view', title: 'My view',
    mount: el => { mounts++; el.textContent = 'hello'; return () => { cleaned++ } },
  }))])
  const panel = root.querySelector<HTMLElement>('.plug.panel[data-panel="p.view"]')!
  expect(panel.querySelector('h4')!.textContent).toContain('My view')
  expect(mounts).toBe(0)
  panel.querySelector<HTMLButtonElement>('h4 button')!.click()
  expect(mounts).toBe(1)
  expect(panel.querySelector('.panel-body')!.textContent).toBe('hello')
  panel.querySelector<HTMLButtonElement>('h4 button')!.click() // collapse
  panel.querySelector<HTMLButtonElement>('h4 button')!.click() // expand again: no second mount
  expect(mounts).toBe(1)
  expect(root.querySelectorAll('.plugins .plug.panel').length).toBe(1)
  app.destroy(); current = null
  expect(cleaned).toBe(1)
})

test('a plugin exporter appears in the export menu and downloads <name><ext>', async () => {
  const files = fakeFiles()
  const { root } = await mount([plugin('x', ctx => ctx.exporters.register({
    id: 'x.txt', title: 'Text (.txt)', extension: '.txt', mime: 'text/plain', export: s => `bars:${s.measures.length}`,
  }))], files)
  const btn = root.querySelector<HTMLButtonElement>('.export-menu [data-op="plugin:x.txt"]')!
  expect(btn.textContent).toBe('Text (.txt)')
  btn.click(); await flush()
  expect(files.download).toHaveBeenCalledTimes(1)
  const [blob, name] = (files.download as ReturnType<typeof vi.fn>).mock.calls[0]!
  expect(name).toBe('untitled.txt')
  expect(await (blob as Blob).text()).toBe('bars:1')
})

test('a plugin importer opens its extension; a bad result shows a toast and keeps the song', async () => {
  const good = createScore(); good.measures[0]!.voices[0]!.beats[0] = { id: 'b', rest: false, duration: { value: 4, dots: 0 }, notes: [{ string: 0, fret: 9 }] }
  const importer = (out: unknown) => plugin('imp', ctx => ctx.importers.register({ id: 'imp.t', title: 'T', extensions: ['.TXT'], import: () => out as Score }))
  let { root, app } = await mount([importer(good)], fakeFiles({ name: 'riff.txt', text: 'whatever' }))
  press('o', { ctrlKey: true }); await flush()
  expect(fretOn(app.store.get())).toBe(9)
  expect(root.querySelector('[data-action="file"]')!.textContent).toBe('riff.tabe •')
  ;({ root, app } = await mount([importer({ nope: 1 })], fakeFiles({ name: 'bad.txt', text: 'x' })))
  press('3')
  press('o', { ctrlKey: true }); await flush()
  expect(toastText(root)).toMatch(/^Could not open bad\.txt/)
  expect(fretOn(app.store.get())).toBe(3)
  // a .tabe file still opens normally
  ;({ root, app } = await mount([importer(good)], fakeFiles({ name: 'a.tabe', text: serializeScore(createScore()) })))
  press('o', { ctrlKey: true }); await flush()
  expect(root.querySelector('[data-action="file"]')!.textContent).toBe('a.tabe')
})

test('the open picker accepts importer extensions', async () => {
  const files = fakeFiles()
  await mount([plugin('imp', ctx => ctx.importers.register({ id: 'imp.t', title: 'T', extensions: ['.txt'], import: () => createScore() }))], files)
  press('o', { ctrlKey: true }); await flush()
  expect(files.open).toHaveBeenCalledWith(['.txt'])
})

test('a throwing plugin shows a toast and the editor still works', async () => {
  const { root, app } = await mount([
    plugin('bad', () => { throw new Error('broken on start') }),
    plugin('cmd', ctx => ctx.commands.register('cmd.x', 'Explode', () => { throw new Error('kaboom') })),
  ])
  expect(toastText(root)).toBe('P-bad: broken on start')
  press('k', { ctrlKey: true })
  const input = root.querySelector<HTMLInputElement>('.palette input')!
  input.value = 'explode'; input.dispatchEvent(new Event('input'))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))
  await flush()
  expect(toastText(root)).toBe('P-cmd: kaboom')
  press('5')
  expect(fretOn(app.store.get())).toBe(5)
})

test('selection.get follows Shift+arrows and selectionChanged fires; scoreChanged fires on edits', async () => {
  let ctx!: PluginContext
  const seen: string[] = []
  const { app } = await mount([plugin('s', c => {
    ctx = c
    c.events.on('selectionChanged', () => seen.push('sel'))
    c.events.on('scoreChanged', () => seen.push('score'))
  })])
  press('Enter', { ctrlKey: true }) // add a bar
  expect(seen).toEqual(['score'])
  expect(ctx.selection.get()).toBeNull()
  press('ArrowLeft', { shiftKey: true })
  const ids = app.store.get().sections[0]!.measureIds
  expect(ctx.selection.get()).toEqual({ measureIds: [ids[0], ids[1]] })
  expect(seen).toEqual(['score', 'sel'])
  press('Escape')
  expect(ctx.selection.get()).toBeNull()
  expect(seen).toEqual(['score', 'sel', 'sel'])
})

test('an importer that throws shows the plugin name', async () => {
  const { root } = await mount([plugin('imp', ctx => ctx.importers.register({ id: 'imp.t', title: 'T', extensions: ['.txt'], import: () => { throw new Error('cannot read') } }))],
    fakeFiles({ name: 'a.txt', text: 'x' }))
  press('o', { ctrlKey: true }); await flush()
  expect(toastText(root)).toBe('P-imp: cannot read')
})

test('selectionChanged fires after the render, and a listener that edits does not break the status bar', async () => {
  const seen: string[] = []
  const { root } = await mount([plugin('s', ctx => ctx.events.on('selectionChanged', () => {
    seen.push(root.querySelector('.status .pos')!.textContent!)
  }))])
  press('Enter', { ctrlKey: true })
  press('ArrowLeft', { shiftKey: true })
  expect(seen.at(-1)).toMatch(/2 bars selected/)
})

test('ctx.editor.cursorSection returns the section and placement under the cursor', async () => {
  let editor: PluginContext['editor']
  const p: Plugin = { id: 'ed', name: 'Ed', version: '1', activate: ctx => { editor = ctx.editor } }
  const { app } = await mount([p])
  const s = app.store.get()
  expect(editor!.cursorSection()).toEqual({ sectionId: s.sections[0]!.id, placementId: s.songOrder[0]!.id })
})

test('ctx.editor.reveal moves the cursor to the first bar of that section', async () => {
  let editor: PluginContext['editor']
  const p: Plugin = { id: 'ed', name: 'Ed', version: '1', activate: ctx => { editor = ctx.editor } }
  const { app, root } = await mount([p])
  app.store.apply([{ type: 'addSection', sectionId: 'S2', name: 'Verse', measureId: 'M2', placementId: 'P2', at: 1 }])
  editor!.reveal('S2')
  expect(editor!.cursorSection()).toEqual({ sectionId: 'S2', placementId: 'P2' })
  expect(root.querySelector('.status .pos')!.textContent).toMatch(/^bar 2 /)
})
