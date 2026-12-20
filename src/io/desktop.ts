/**
 * The desktop (Tauri) side of file handling. Only main.ts loads this file, and only inside the
 * desktop app, so the browser build never pulls in Tauri code.
 */
import { withExt, type FileIO, type FileRef, type OpenedFile } from './files'
import type { DesktopHooks } from '../ui/app'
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
      let path = handle && 'path' in handle ? handle.path : null
      if (!path) {
        path = await bridge.save({ defaultPath: withExt(name), filters: [SONG] })
        if (!path) return null
      }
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
  const [{ invoke }, dialog] = await Promise.all([import('@tauri-apps/api/core'), import('@tauri-apps/plugin-dialog')])
  const one = (r: string | string[] | null) => (Array.isArray(r) ? (r[0] ?? null) : r)
  return {
    open: async o => one(await dialog.open({ multiple: false, directory: false, filters: o.filters })),
    save: o => dialog.save(o),
    invoke: (cmd, args) => invoke(cmd, args),
  }
}


/** The file the app was started with (a double-click in Explorer), or null. A read error rejects with a message for the user. */
export async function initialFile(bridge: TauriBridge): Promise<OpenedFile | null> {
  const path = await bridge.invoke<string | null>('initial_file')
  if (!path) return null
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

/** The real window's buttons and backdrop, for the glass frame. */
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
