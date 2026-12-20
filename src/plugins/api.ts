/**
 * The tab.editor plugin API (version 1). This is the only file a plugin imports from.
 * See docs/plugins.md for a guide.
 */
import type { Edit } from '../core/edits'
import type { Beat, Duration, Measure, Note, Score, Section, TimeSig } from '../core/model'

export const API_VERSION = 1

export type { Beat, Duration, Edit, Measure, Note, Score, Section, TimeSig }

export interface Plugin {
  /** lower case letters, digits, '-' and '.', e.g. 'text-tab' */
  id: string
  name: string
  version: string
  /** the API version the plugin was written for (default 1) */
  apiVersion?: number
  activate(ctx: PluginContext): void | Promise<void>
}

export interface PanelSpec {
  id: string
  title: string
  /** called once, the first time the panel is opened; may return a cleanup function */
  mount(el: HTMLElement): void | (() => void)
}

export interface ExporterSpec {
  id: string
  title: string
  /** e.g. '.txt' */
  extension: string
  mime: string
  export(score: Score): string | Blob | Promise<string | Blob>
}

export interface ImporterSpec {
  id: string
  title: string
  /** e.g. ['.txt'] */
  extensions: string[]
  import(text: string): Score | Promise<Score>
}

export type PluginEvent = 'scoreChanged' | 'selectionChanged'

export interface PluginContext {
  readonly apiVersion: number
  commands: { register(id: string, title: string, run: () => void | Promise<void>): void }
  /** key like 'Ctrl+Alt+T'; must include Ctrl or Alt */
  keybindings: { add(key: string, commandId: string): void }
  panels: { register(panel: PanelSpec): void }
  score: {
    /** a copy of the song; changing it changes nothing */
    get(): Score
    /** applies edits as one undo step; throws PluginEditError and changes nothing if they are invalid */
    apply(edits: Edit[]): void
  }
  /** the selected measures in reading order, or null */
  selection: { get(): { measureIds: string[] } | null }
  events: { on(event: PluginEvent, fn: () => void): () => void }
  exporters: { register(exporter: ExporterSpec): void }
  importers: { register(importer: ImporterSpec): void }
  /** a short message to the user, e.g. "Copied" */
  notify(message: string): void
}

export class PluginEditError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PluginEditError'
  }
}
