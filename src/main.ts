import './ui/styles.css'
import { mountApp } from './ui/app'
import { idbAutosave } from './io/autosave'
import { restoreSession } from './io/restore'
import { builtinPlugins } from './plugins'

const LOAD_TIMEOUT_MS = 2000

const root = document.getElementById('app')
if (root) {
  const autosave = idbAutosave()
  // never leave the page blank if IndexedDB hangs
  const timeout = new Promise<{ notice: string }>(resolve =>
    setTimeout(() => resolve({ notice: 'Your last session took too long to load, so a new song was started.' }), LOAD_TIMEOUT_MS))
  const restored = await Promise.race([restoreSession(autosave), timeout])
  mountApp(root, { ...restored, autosave, plugins: builtinPlugins })
}
