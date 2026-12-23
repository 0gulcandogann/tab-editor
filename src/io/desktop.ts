/**
 * The desktop (Tauri) side of file handling. Only main.ts loads this file, and only inside the
 * desktop app, so the browser build never pulls in Tauri code.
 */
import { withExt, type FileIO, type FileRef, type OpenedFile } from './files'
import type { DesktopHooks, FileState } from '../ui/app'
import type { WindowControls } from '../ui/frame'

interface Filter { name: string; extensions: string[] }

/** The few Tauri calls the app needs; tests pass a fake. */
export interface TauriBridge {
  open(o: { filters: Filter[] }): Promise<string | null>
  save(o: { defaultPath: string; filters: Filter[] }): Promise<string | null>
  invoke<T>(cmd: 'read_text' | 'write_text' | 'write_bytes' | 'initial_file', args?: Record<string, unknown>): Promise<T>
}

const SONG: Filter = { name: 'tab.editor song', extensions: ['tabe'] }

export { isDesktop } from './isDesktop'

/** What the Rust side (files.rs) answers for a path that the user has not chosen in a dialog. */
const NOT_CHOSEN = 'not-chosen'

const basename = (path: string) => path.split(/[\\/]/).pop() || path
/** Tauri commands reject with the OS message as a plain string; make it an Error. */
async function call<T>(b: TauriBridge, cmd: Parameters<TauriBridge['invoke']>[0], args: Record<string, unknown>): Promise<T> {
  try {
    return await b.invoke<T>(cmd, args)
  } catch (e) {
    throw e instanceof Error ? e : new Error(String(e))
  }
}

export function desktopFileIO(bridge: TauriBridge): FileIO {
  return {
    async open(extensions = []) {
      const filters = [SONG]
      if (extensions.length) filters.push({ name: 'Songs from plugins', extensions: extensions.map(x => x.replace(/^\./, '')) })
      const path = await bridge.open({ filters })
      if (!path) return null
      const text = await call<string>(bridge, 'read_text', { path })
      return { name: basename(path), text, handle: { path } }
    },
    async save(text, name, handle?: FileRef) {
      const known = handle && 'path' in handle ? handle.path : null
      if (known) {
        try {
          await call(bridge, 'write_text', { path: known, text })
          return { name: basename(known), handle: { path: known } }
        } catch (e) {
          // remembered by an older version of the app: the user confirms the place once
          if ((e as Error).message !== NOT_CHOSEN) throw e
        }
      }
      const path = await bridge.save({ defaultPath: known ?? withExt(name), filters: [SONG] })
      if (!path) return null
      await call(bridge, 'write_text', { path, text })
      return { name: basename(path), handle: { path } }
    },
    async download(blob, name) {
      const ext = /\.([a-z0-9]+)$/i.exec(name)?.[1]
      const path = await bridge.save({ defaultPath: name, filters: ext ? [{ name: `${ext.toUpperCase()} file`, extensions: [ext] }] : [] })
      if (!path) return
      const bytes = Array.from(new Uint8Array(await blob.arrayBuffer()))
      await call(bridge, 'write_bytes', { path, bytes })
    },
  }
}

/** The real bridge, loaded on demand. */
export async function tauriBridge(): Promise<TauriBridge> {
  const { invoke } = await import('@tauri-apps/api/core')
  return {
    open: o => invoke<string | null>('pick_open', { filters: o.filters }),
    save: o => invoke<string | null>('pick_save', { name: o.defaultPath, filters: o.filters }),
    invoke: (cmd, args) => invoke(cmd, args),
  }
}


/** The file the app was started with (a double-click in Explorer), or null. A read error rejects with a message for the user. */
export async function initialFile(bridge: TauriBridge): Promise<OpenedFile | null> {
  const path = await bridge.invoke<string | null>('initial_file')
  return path ? readSong(bridge, path) : null
}

/** Reads the song at a path; a read error rejects with a message for the user. */
export async function readSong(bridge: TauriBridge, path: string): Promise<OpenedFile> {
  try {
    return { name: basename(path), text: await call<string>(bridge, 'read_text', { path }), handle: { path } }
  } catch (e) {
    throw new Error(`Could not open ${basename(path)}: ${e instanceof Error ? e.message : String(e)}`)
  }
}

/** The real window: its title, and asking before it closes. */
export async function desktopHooks(): Promise<DesktopHooks> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const win = getCurrentWindow()
  return {
    setTitle: title => { void win.setTitle(title) },
    onCloseRequested(fn) {
      void win.onCloseRequested(async event => {
        if (!(await fn())) event.preventDefault()
      })
    },
  }
}

/** The real window's buttons and backdrop, for the window frame. */
export async function windowControls(): Promise<WindowControls> {
  const { getCurrentWindow } = await import('@tauri-apps/api/window')
  const win = getCurrentWindow()
  return {
    minimize: () => { void win.minimize() },
    toggleMaximize: () => { void win.toggleMaximize() },
    close: () => { void win.close() },
    isMaximized: () => win.isMaximized(),
    onResized: fn => { void win.onResized(() => fn()) },
    setTheme: theme => { void win.setTheme(theme) },
  }
}

const FILE_KEY = 'tab-editor.file'

/**
 * Remembers which file the autosaved song belongs to, so the next launch reopens it under its name,
 * saves back to it, and knows whether it had unsaved edits. Only songs saved to a path are remembered.
 */
export function fileMemory(storage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>) {
  return {
    last(): FileState | undefined {
      try {
        const v: unknown = JSON.parse(storage.getItem(FILE_KEY) ?? 'null')
        if (!v || typeof v !== 'object') return undefined
        const { name, path, dirty } = v as Record<string, unknown>
        if (typeof name !== 'string' || typeof path !== 'string' || typeof dirty !== 'boolean') return undefined
        return { name, handle: { path }, dirty }
      } catch {
        return undefined
      }
    },
    remember(state: FileState) {
      if (state.handle && 'path' in state.handle) {
        storage.setItem(FILE_KEY, JSON.stringify({ name: state.name, path: state.handle.path, dirty: state.dirty }))
      } else {
        storage.removeItem(FILE_KEY)
      }
    },
  }
}

/** A .tabe double-clicked while the app is open comes to this window (the system starts no second copy). */
export async function onOpenRequest(fn: (path: string) => void): Promise<void> {
  const { listen } = await import('@tauri-apps/api/event')
  await listen<string>('open-file', e => fn(e.payload))
}

/** Tauri's invoke, for the AI service commands. */
export async function rawInvoke(): Promise<import('./ai').Invoke> {
  const { invoke } = await import('@tauri-apps/api/core')
  return invoke as import('./ai').Invoke
}
