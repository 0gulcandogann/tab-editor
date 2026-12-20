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
import { restoreSession } from './io/restore'
import { builtinPlugins } from './plugins'
import { isDesktop } from './io/isDesktop'

const LOAD_TIMEOUT_MS = 2000

const root = document.getElementById('app')
if (root) {
  // in the desktop app the glass window frame goes up first, while the last session loads
  const shell = isDesktop() ? startDesktop(root) : null
  const autosave = idbAutosave()
  // never leave the page blank if IndexedDB hangs
  const timeout = new Promise<{ notice: string }>(resolve =>
    setTimeout(() => resolve({ notice: 'Your last session took too long to load, so a new song was started.' }), LOAD_TIMEOUT_MS))
  const restored = await Promise.race([restoreSession(autosave), timeout])
  if (shell) {
    // the desktop app (Tauri): native dialogs, window title, and the file it was started with
    const { desktop, bridge, frame, hooks } = await shell
    const app = mountApp(frame.content, {
      ...restored, autosave, plugins: builtinPlugins, files: desktop.desktopFileIO(bridge),
      desktop: { ...hooks, setTitle: title => { frame.setTitle(title); hooks.setTitle(title) } },
    })
    await app.ready
    try {
      const file = await desktop.initialFile(bridge)
      if (file) await app.openText(file.name, file.text, file.handle)
    } catch (e) {
      app.notify(e instanceof Error ? e.message : String(e))
    }
  } else {
    mountApp(root, { ...restored, autosave, plugins: builtinPlugins })
  }
}

async function startDesktop(root: HTMLElement) {
  const [desktop, { mountFrame }] = await Promise.all([import('./io/desktop'), import('./ui/frame')])
  const frame = mountFrame(root, await desktop.windowControls())
  const [bridge, hooks] = await Promise.all([desktop.tauriBridge(), desktop.desktopHooks()])
  return { desktop, bridge, frame, hooks }
}
