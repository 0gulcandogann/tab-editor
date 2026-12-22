import { applyEdit } from '../core/edits'
import { FormatError, validateScore } from '../core/format'
import type { Score } from '../core/model'
import type { Store } from '../core/store'
import { API_VERSION, PluginEditError, type AiAccess, type EditorAccess, type ExporterSpec, type ImporterSpec, type PanelSpec, type Plugin, type PluginContext, type PluginEvent } from './api'

export interface HostDeps {
  store: Store
  getSelection(): { measureIds: string[] } | null
  report(pluginName: string, err: unknown): void
  notify(message: string): void
  editor?: EditorAccess
  /** given only to built-in plugins */
  ai?: AiAccess
}

export interface HostCommand { id: string; title: string; plugin: string; /** its shortcut, like Ctrl+S */ keys?: string }
export interface HostPanel { id: string; title: string; plugin: string; mount(el: HTMLElement): (() => void) | void }
export type HostExporter = ExporterSpec & { plugin: string }
export type HostImporter = ImporterSpec & { plugin: string }

export interface PluginHost {
  /** activates the plugins side by side; `onSettled` runs as each one finishes */
  activate(plugins: Plugin[], onSettled?: () => void): Promise<void>
  commands(): HostCommand[]
  /** errors are reported, never thrown */
  runCommand(id: string): Promise<void>
  commandForKey(key: string): string | undefined
  /** mount is wrapped: a throwing panel is reported */
  panels(): HostPanel[]
  exporters(): HostExporter[]
  importers(): HostImporter[]
  /** runs an exporter; null (and a report) if it fails */
  runExporter(id: string, score?: Score): Promise<Blob | null>
  /** runs an importer: null (and a report) if the plugin throws; FormatError naming the importer for an invalid song */
  runImporter(id: string, text: string): Promise<Score | null>
  emit(event: PluginEvent): void
  addBuiltinCommand(id: string, title: string, run: () => void | Promise<void>, keys?: string): void
}

const PLUGIN_ID = /^[a-z0-9][a-z0-9-.]*$/
/** shortcuts the editor itself uses; plugins cannot take them */
const RESERVED = new Set([
  'Ctrl+Z', 'Ctrl+Y', 'Ctrl+Shift+Z', 'Ctrl+C', 'Ctrl+X', 'Ctrl+V', 'Ctrl+A', 'Ctrl+G', 'Ctrl+S', 'Ctrl+Shift+S', 'Ctrl+O', 'Ctrl+I', 'Ctrl+K', 'Ctrl+,', 'Ctrl+B', 'Ctrl+Alt+B',
  'Ctrl+Enter', 'Ctrl+Backspace', 'Ctrl+ArrowLeft', 'Ctrl+ArrowRight', 'Ctrl+ArrowUp', 'Ctrl+ArrowDown',
])

/**
 * 'Ctrl+Alt+Shift+K'; Cmd counts as Ctrl; single letters are upper case.
 * With a modifier, letters and digits come from the physical key (`code`), so Option+T on a Mac
 * ('†'), Ctrl+Shift+1 ('!') and AltGr layouts still give 'T' and '1'.
 */
export function keyName(e: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }): string {
  const parts: string[] = []
  if (e.ctrlKey || e.metaKey) parts.push('Ctrl')
  if (e.altKey) parts.push('Alt')
  if (e.shiftKey) parts.push('Shift')
  const physical = parts.length ? /^(?:Key([A-Z])|Digit([0-9]))$/.exec(e.code ?? '') : null
  const key = physical ? (physical[1] ?? physical[2]!) : e.key
  parts.push(key.length === 1 ? key.toUpperCase() : key)
  return parts.join('+')
}

const EXTENSION = /^\.[a-z0-9]{1,15}$/i
function checkExtension(x: unknown): string {
  if (typeof x !== 'string' || !EXTENSION.test(x)) throw new Error(`"${String(x)}" is not a file extension like ".txt"`)
  return x.toLowerCase()
}

function parseKey(key: string): string {
  const bits = key.split('+').map(b => b.trim()).filter(Boolean)
  const last = bits.pop() ?? ''
  const mods = new Set(bits.map(b => b.toLowerCase()))
  return keyName({ key: last, ctrlKey: mods.has('ctrl') || mods.has('cmd') || mods.has('meta'), metaKey: false, altKey: mods.has('alt'), shiftKey: mods.has('shift') })
}

function toBlob(out: string | Blob, mime: string): Blob {
  return typeof out === 'string' ? new Blob([out], { type: mime }) : out
}

export function createPluginHost(deps: HostDeps): PluginHost {
  const commands = new Map<string, HostCommand & { run: () => void | Promise<void> }>()
  const keys = new Map<string, string>()
  const panels: HostPanel[] = []
  const exporters: HostExporter[] = []
  const importers: HostImporter[] = []
  const listeners: { event: PluginEvent; plugin: string; fn: () => void }[] = []
  const pluginIds = new Set<string>()
  let emitting = false

  const guard = <T>(plugin: string, fn: () => T): T | undefined => {
    try { return fn() } catch (e) { deps.report(plugin, e); return undefined }
  }

  function contextFor(p: Plugin, added: (() => void)[]): PluginContext {
    const name = p.name
    const own = (id: string, what: string) => {
      if (!id.startsWith(`${p.id}.`)) throw new Error(`${what} id "${id}" must start with "${p.id}."`)
    }
    const track = <T>(list: T[], item: T) => { list.push(item); added.push(() => list.splice(list.indexOf(item), 1)) }
    return {
      apiVersion: API_VERSION,
      commands: {
        register(id, title, run) {
          own(id, 'command')
          if (commands.has(id)) throw new Error(`command "${id}" is already registered`)
          commands.set(id, { id, title, plugin: name, run })
          added.push(() => commands.delete(id))
        },
      },
      keybindings: {
        add(key, commandId) {
          const k = parseKey(key)
          if (!/^(Ctrl|Alt)\+/.test(k)) throw new Error(`the shortcut ${k} needs Ctrl or Alt`)
          if (RESERVED.has(k) || RESERVED.has(k.replace('+Shift', ''))) throw new Error(`the shortcut ${k} is used by the editor`)
          if (keys.has(k)) throw new Error(`the shortcut ${k} is already taken`)
          if (!commands.has(commandId)) throw new Error(`no command "${commandId}"`)
          keys.set(k, commandId)
          added.push(() => keys.delete(k))
        },
      },
      panels: {
        register(spec: PanelSpec) {
          own(spec.id, 'panel')
          track(panels, {
            id: spec.id, title: spec.title, plugin: name,
            mount: el => guard(name, () => spec.mount(el)) ?? undefined,
          })
        },
      },
      score: {
        get: () => structuredClone(deps.store.get()),
        apply(edits) {
          if (emitting) throw new PluginEditError('a plugin cannot change the song while it handles an event')
          if (Array.isArray(edits) && edits.length === 0) return
          let next: Score
          try {
            const list = structuredClone(edits)
            // the checked, rebuilt song is what gets stored, never the raw result
            next = validateScore(list.reduce(applyEdit, deps.store.get()))
          } catch (e) {
            throw new PluginEditError(e instanceof Error ? e.message : String(e))
          }
          deps.store.commit(next)
        },
      },
      selection: {
        get() {
          const s = deps.getSelection()
          return s ? { measureIds: [...s.measureIds] } : null
        },
      },
      events: {
        on(event, fn) {
          const l = { event, plugin: name, fn }
          listeners.push(l)
          const off = () => { const i = listeners.indexOf(l); if (i >= 0) listeners.splice(i, 1) }
          added.push(off)
          return off
        },
      },
      exporters: { register(spec) { own(spec.id, 'exporter'); track(exporters, { ...spec, extension: checkExtension(spec.extension), plugin: name }) } },
      importers: { register(spec) { own(spec.id, 'importer'); track(importers, { ...spec, extensions: spec.extensions.map(checkExtension), plugin: name }) } },
      notify: message => deps.notify(String(message)),
      ...(deps.editor ? { editor: deps.editor } : {}),
      ...(p.builtin && deps.ai ? { ai: deps.ai } : {}),
    }
  }

  return {
    async activate(plugins, onSettled) {
      const runs: Promise<void>[] = []
      for (const p of plugins) {
        const name = p.name || p.id
        if (!PLUGIN_ID.test(p.id ?? '')) { deps.report(name, new Error(`bad plugin id "${p.id}"`)); continue }
        if (pluginIds.has(p.id)) { deps.report(name, new Error(`plugin "${p.id}" is already loaded`)); continue }
        if ((p.apiVersion ?? 1) > API_VERSION) { deps.report(name, new Error('this plugin needs a newer version of tab.editor')); continue }
        pluginIds.add(p.id)
        const added: (() => void)[] = []
        // side by side: a plugin that never finishes starting does not hold back the others
        runs.push((async () => {
          try {
            await p.activate(contextFor(p, added))
          } catch (e) {
            added.reverse().forEach(undo => undo())
            deps.report(name, e)
          }
          onSettled?.()
        })())
      }
      await Promise.all(runs)
    },
    commands: () => [...commands.values()].map(({ id, title, plugin, keys: own }) => {
      const k = own ?? [...keys].find(([, command]) => command === id)?.[0]
      return { id, title, plugin, ...(k ? { keys: k } : {}) }
    }),
    async runCommand(id) {
      const c = commands.get(id)
      if (!c) return
      try { await c.run() } catch (e) { deps.report(c.plugin, e) }
    },
    commandForKey: key => keys.get(key),
    panels: () => [...panels],
    exporters: () => [...exporters],
    importers: () => [...importers],
    async runExporter(id, score) {
      const x = exporters.find(e => e.id === id)
      if (!x) return null
      try {
        const out: unknown = await x.export(structuredClone(score ?? deps.store.get()))
        if (typeof out !== 'string' && !(out instanceof Blob)) throw new Error('the export must return text or a Blob')
        return toBlob(out, x.mime)
      } catch (e) {
        deps.report(x.plugin, e)
        return null
      }
    },
    async runImporter(id, text) {
      const x = importers.find(i => i.id === id)
      if (!x) throw new Error(`no importer "${id}"`)
      let raw: unknown
      try { raw = await x.import(text) } catch (e) { deps.report(x.plugin, e); return null }
      try { return validateScore(raw) } catch (e) {
        throw new FormatError(`${x.title} made a song that is not valid (${e instanceof Error ? e.message : String(e)})`)
      }
    },
    emit(event) {
      const outer = emitting
      emitting = true
      try {
        for (const l of [...listeners]) if (l.event === event) guard(l.plugin, l.fn)
      } finally {
        emitting = outer
      }
    },
    addBuiltinCommand(id, title, run, keys) {
      commands.set(id, { id, title, plugin: 'tab.editor', run, ...(keys ? { keys } : {}) })
    },
  }
}
