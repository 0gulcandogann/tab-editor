import { API_VERSION, PluginEditError, type Plugin, type PluginContext } from '../../src/plugins/api'
import { createPluginHost, keyName, type HostDeps } from '../../src/plugins/host'
import type { Edit } from '../../src/core/edits'
import { createScore, type Measure } from '../../src/core/model'
import { createStore } from '../../src/core/store'

function setup(selection: { measureIds: string[] } | null = null) {
  const store = createStore(createScore())
  const reports: { plugin: string; message: string }[] = []
  const notes: string[] = []
  const deps: HostDeps = {
    store,
    getSelection: () => selection,
    report: (plugin, err) => reports.push({ plugin, message: err instanceof Error ? err.message : String(err) }),
    notify: m => notes.push(m),
  }
  return { store, reports, notes, host: createPluginHost(deps) }
}
function plugin(id: string, activate: (ctx: PluginContext) => void | Promise<void>, extra: Partial<Plugin> = {}): Plugin {
  return { id, name: `Plugin ${id}`, version: '1.0.0', activate, ...extra }
}
const mid = (s: { measures: { id: string }[] }) => s.measures[0]!.id

test('activate gives each plugin a context; commands are listed and run', async () => {
  const { host } = setup()
  let ran = 0
  let api = 0
  await host.activate([plugin('a', ctx => { api = ctx.apiVersion; ctx.commands.register('a.go', 'Go', () => { ran++ }) })])
  expect(api).toBe(API_VERSION)
  expect(host.commands()).toEqual([{ id: 'a.go', title: 'Go', plugin: 'Plugin a' }])
  await host.runCommand('a.go')
  expect(ran).toBe(1)
})

test('a plugin whose activate throws is reported and its registrations are dropped; the next plugin still loads', async () => {
  const { host, reports } = setup()
  await host.activate([
    plugin('bad', ctx => { ctx.commands.register('bad.x', 'X', () => {}); throw new Error('boom') }),
    plugin('good', ctx => ctx.commands.register('good.y', 'Y', () => {})),
  ])
  expect(reports).toEqual([{ plugin: 'Plugin bad', message: 'boom' }])
  expect(host.commands().map(c => c.id)).toEqual(['good.y'])
})

test('a newer apiVersion is not activated and is reported', async () => {
  const { host, reports } = setup()
  let activated = false
  await host.activate([plugin('new', () => { activated = true }, { apiVersion: API_VERSION + 1 })])
  expect(activated).toBe(false)
  expect(reports[0]!.message).toMatch(/newer/)
})

test('plugin ids must be well formed and unique', async () => {
  const { host, reports } = setup()
  await host.activate([plugin('Bad Id', () => {}), plugin('ok', () => {}), plugin('ok', () => {})])
  expect(reports.length).toBe(2)
})

test('command ids must be namespaced and unique', async () => {
  const { host, reports } = setup()
  await host.activate([
    plugin('a', ctx => ctx.commands.register('other.x', 'X', () => {})),
    plugin('b', ctx => { ctx.commands.register('b.x', 'X', () => {}); ctx.commands.register('b.x', 'X again', () => {}) }),
  ])
  expect(reports.map(r => r.plugin)).toEqual(['Plugin a', 'Plugin b'])
  expect(host.commands()).toEqual([])
})

test('keybindings need Ctrl or Alt and cannot take built-in or taken keys', async () => {
  const { host, reports } = setup()
  await host.activate([
    plugin('a', ctx => { ctx.commands.register('a.t', 'T', () => {}); ctx.keybindings.add('Ctrl+Alt+T', 'a.t') }),
    plugin('b', ctx => { ctx.commands.register('b.t', 'T', () => {}); ctx.keybindings.add('ctrl+alt+t', 'b.t') }),
    plugin('c', ctx => { ctx.commands.register('c.t', 'T', () => {}); ctx.keybindings.add('Ctrl+S', 'c.t') }),
    plugin('d', ctx => { ctx.commands.register('d.t', 'T', () => {}); ctx.keybindings.add('Q', 'd.t') }),
    plugin('e', ctx => ctx.keybindings.add('Alt+E', 'e.missing')),
  ])
  expect(host.commandForKey('Ctrl+Alt+T')).toBe('a.t')
  expect(reports.map(r => r.plugin)).toEqual(['Plugin b', 'Plugin c', 'Plugin d', 'Plugin e'])
})

test('keyName normalizes modifiers and letter case', () => {
  expect(keyName({ key: 't', ctrlKey: true, metaKey: false, altKey: true, shiftKey: false })).toBe('Ctrl+Alt+T')
  expect(keyName({ key: 'K', ctrlKey: false, metaKey: true, altKey: false, shiftKey: true })).toBe('Ctrl+Shift+K')
  expect(keyName({ key: '5', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false })).toBe('5')
})

test('a throwing command, panel mount or exporter is reported, not thrown', async () => {
  const { host, reports } = setup()
  await host.activate([plugin('a', ctx => {
    ctx.commands.register('a.boom', 'Boom', async () => { throw new Error('cmd') })
    ctx.panels.register({ id: 'a.p', title: 'P', mount: () => { throw new Error('mount') } })
    ctx.exporters.register({ id: 'a.x', title: 'X', extension: '.x', mime: 'text/plain', export: () => { throw new Error('exp') } })
  })])
  await host.runCommand('a.boom')
  host.panels()[0]!.mount({} as HTMLElement)
  await expect(host.runExporter('a.x')).resolves.toBeNull()
  expect(reports.map(r => r.message)).toEqual(['cmd', 'mount', 'exp'])
})

test('score.get returns a copy; mutating it or the edits after apply changes nothing', async () => {
  const { host, store } = setup()
  let ctx!: PluginContext
  await host.activate([plugin('a', c => { ctx = c })])
  const copy = ctx.score.get()
  copy.measures[0]!.voices[0]!.beats[0]!.notes.push({ string: 0, fret: 9 })
  copy.meta.title = 'hacked'
  expect(store.get().meta.title).toBe('')
  expect(store.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([])
  const edits = [{ type: 'setNote' as const, measureId: mid(store.get()), beat: 0, string: 0, fret: 3 }]
  ctx.score.apply(edits)
  edits[0]!.fret = 20
  expect(store.get().measures[0]!.voices[0]!.beats[0]!.notes[0]!.fret).toBe(3)
})

test('score.apply: one undo step; bad edits and invalid results throw PluginEditError with no history', async () => {
  const { host, store } = setup()
  let ctx!: PluginContext
  await host.activate([plugin('a', c => { ctx = c })])
  const m = mid(store.get())
  ctx.score.apply([
    { type: 'setNote', measureId: m, beat: 0, string: 0, fret: 3 },
    { type: 'setNote', measureId: m, beat: 0, string: 1, fret: 5 },
  ])
  store.undo()
  expect(store.get().measures[0]!.voices[0]!.beats[0]!.notes).toEqual([])
  expect(store.canUndo()).toBe(false)
  const bar: Measure = { id: 'x', voices: [{ beats: [{ id: 'x.0', rest: false, duration: { value: 1, dots: 0 }, notes: [{ string: 0, fret: 30 }] }] }] }
  const sec = store.get().sections[0]!.id
  for (const bad of <Edit[][]>[
    [{ type: 'setNote' as const, measureId: 'nope', beat: 0, string: 0, fret: 1 }],
    [{ type: 'replaceMeasures' as const, sectionId: sec, from: 0, count: 1, pasteId: 'R', measures: [bar] }],
    [{ type: 'replaceMeasures' as const, sectionId: sec, from: 0, count: 1, pasteId: 'R', measures: [] }],
  ]) expect(() => ctx.score.apply(bad)).toThrow(PluginEditError)
  expect(store.canUndo()).toBe(false)
})

test('selection.get returns a copy of the host selection', async () => {
  const sel = { measureIds: ['A', 'B'] }
  const { host } = setup(sel)
  let ctx!: PluginContext
  await host.activate([plugin('a', c => { ctx = c })])
  const got = ctx.selection.get()!
  expect(got).toEqual(sel)
  got.measureIds.push('C')
  expect(sel.measureIds).toEqual(['A', 'B'])
})

test('events: scoreChanged and selectionChanged reach listeners; unsubscribe works; a throwing listener is reported', async () => {
  const { host, reports } = setup()
  const seen: string[] = []
  let off!: () => void
  await host.activate([plugin('a', ctx => {
    off = ctx.events.on('scoreChanged', () => seen.push('score'))
    ctx.events.on('selectionChanged', () => seen.push('sel'))
    ctx.events.on('scoreChanged', () => { throw new Error('listener') })
  })])
  host.emit('scoreChanged'); host.emit('selectionChanged')
  off()
  host.emit('scoreChanged')
  expect(seen).toEqual(['score', 'sel'])
  expect(reports.map(r => r.message)).toEqual(['listener', 'listener'])
})

test('notify passes a message to the host', async () => {
  const { host, notes } = setup()
  await host.activate([plugin('a', ctx => ctx.notify('Copied'))])
  expect(notes).toEqual(['Copied'])
})

test('addBuiltinCommand lists app commands first and they run', async () => {
  const { host } = setup()
  let ran = false
  host.addBuiltinCommand('app.new', 'New song', () => { ran = true })
  await host.activate([plugin('a', ctx => ctx.commands.register('a.z', 'Z', () => {}))])
  expect(host.commands().map(c => c.id)).toEqual(['app.new', 'a.z'])
  await host.runCommand('app.new')
  expect(ran).toBe(true)
})
