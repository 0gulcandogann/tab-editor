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
  /** set for the plugins that ship with tab.editor; only they get `ctx.ai` */
  builtin?: boolean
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

/** An image for the AI, as PNG bytes. */
export interface AiImage { mime: 'image/png'; data: Uint8Array }
export interface AiRequest {
  prompt: string
  images: AiImage[]
  /** JSON Schema the answer must follow (strict: every property required, no extra properties) */
  schema: object
}
export interface AiStatus {
  ready: boolean
  /** what the user picked, e.g. "Claude · subscription (Claude Code 3.1.0)" */
  label: string
  /** why it is not ready, for the user; null when ready */
  problem: string | null
}
/** The AI the user set up in AI settings. Built-in plugins only, and only in the desktop app. */
export interface AiAccess {
  status(): Promise<AiStatus>
  /** resolves with the answer as JSON; rejects with an Error whose message is meant for the user */
  run(req: AiRequest, opts?: { signal?: AbortSignal }): Promise<unknown>
  openSettings(): void
}
export interface EditorAccess {
  /** the section and the placement (one appearance of it in the song) under the cursor */
  cursorSection(): { sectionId: string; placementId: string } | null
  /** moves the cursor to the first bar of the section's first placement */
  reveal(sectionId: string): void
}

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
  /** the cursor; may be missing in hosts without an editor */
  editor?: EditorAccess
  /** the user's AI (desktop app, built-in plugins only) */
  ai?: AiAccess
}

export class PluginEditError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'PluginEditError'
  }
}
