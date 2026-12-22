// fonts ship with the app (no request to a font service; the desktop app works offline)
import '@fontsource/inter/400.css'
import '@fontsource/inter/500.css'
import '@fontsource/inter/600.css'
import '@fontsource/jetbrains-mono/400.css'
import '@fontsource/jetbrains-mono/500.css'
import '@fontsource/jetbrains-mono/700.css'
import './ui/styles.css'
import { mountApp } from './ui/app'
import { idbAutosave } from './io/autosave'
import { idbHistory } from './io/history'
import { restoreSession } from './io/restore'
import { builtinPlugins } from './plugins'
import { desktopPlatform, isDesktop, type DesktopPlatform } from './io/isDesktop'

const LOAD_TIMEOUT_MS = 2000

const root = document.getElementById('app')
if (root) {
  // in the desktop app the window frame goes up first, while the last session loads
  const shell = isDesktop() ? startDesktop(root, desktopPlatform()) : null
  const autosave = idbAutosave(), history = idbHistory()
  // never leave the page blank if IndexedDB hangs
  const timeout = new Promise<{ notice: string }>(resolve =>
    setTimeout(() => resolve({ notice: 'Your last session took too long to load, so a new song was started.' }), LOAD_TIMEOUT_MS))
  const restored = await Promise.race([restoreSession(autosave), timeout])
  if (shell) {
    // the desktop app (Tauri): native dialogs, window title, and the file it was started with
    const { desktop, bridge, frame, hooks } = await shell
    const memory = desktop.fileMemory(localStorage)
    const [{ desktopAi }, { openAiSettings }, invoke] = await Promise.all([import('./io/ai'), import('./ui/aiSettings'), desktop.rawInvoke()])
    const [{ desktopFetch }, { tauriUpdater, justUpdated }] = await Promise.all([import('./io/fetchPage'), import('./io/updates')])
    const version = await import('@tauri-apps/api/app').then(a => a.getVersion()).catch(() => undefined)
    const ai = desktopAi(invoke, localStorage, () => openAiSettings(document.body, { invoke, storage: localStorage }))
    const app = mountApp(frame?.content ?? root, {
      ...restored, autosave, history, plugins: builtinPlugins, files: desktop.desktopFileIO(bridge),
      lastFile: memory.last(), onFileState: state => memory.remember(state), ai, fetchPage: desktopFetch(invoke), updater: await tauriUpdater(localStorage),
      ...(version ? { version } : {}),
      desktop: { ...hooks, setTitle: title => { frame?.setTitle(title); hooks.setTitle(title) } },
    })
    await app.ready
    const show = (e: unknown) => app.notify(e instanceof Error ? e.message : String(e))
    // a file double-clicked while the app is open (on macOS also the one it was started with), then
    // the file given at start-up; unsaved work is asked about first
    await desktop.onOpenRequest(path => {
      desktop.readSong(bridge, path).then(f => app.openText(f.name, f.text, f.handle, { ask: true })).catch(show)
    }).catch(show)
    try {
      const file = justUpdated(localStorage) ? null : await desktop.initialFile(bridge)
      if (file) await app.openText(file.name, file.text, file.handle, { ask: true })
    } catch (e) {
      show(e)
    }
  } else {
    mountApp(root, { ...restored, autosave, history, plugins: builtinPlugins })
  }
}

/** Windows and macOS get the app's own title bar; Linux keeps the system's window frame. */
async function startDesktop(root: HTMLElement, platform: DesktopPlatform) {
  const [desktop, { mountFrame }] = await Promise.all([import('./io/desktop'), import('./ui/frame')])
  const frame = platform === 'linux' ? null : mountFrame(root, await desktop.windowControls(), platform)
  const [bridge, hooks] = await Promise.all([desktop.tauriBridge(), desktop.desktopHooks()])
  return { desktop, bridge, frame, hooks }
}
