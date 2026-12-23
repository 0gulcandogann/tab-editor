/** Looks for a newer version of the desktop app and installs it. Nothing is downloaded before the user says so. */

export interface Update {
  version: string
  /** downloads, installs and starts the new version; `onProgress` gets 0-1, or null when the size is not known */
  install(onProgress: (part: number | null) => void): Promise<void>
}
export interface Updater {
  check(): Promise<Update | null>
  /** false where the system's package manager owns the app (.deb): then only the page is shown */
  canInstall(): Promise<boolean>
}
export const DOWNLOAD_PAGE = 'github.com/0gulcandogann/tab-editor/releases/latest'

const KEY = 'tab-editor.updates', HOUR = 60 * 60 * 1000, DAY = 24 * HOUR
/** How long an open app waits before it looks again. */
const AGAIN = 3 * HOUR
interface Saved { off: boolean; asked: number; later: { version: string; at: number } | null }
type Store = Pick<Storage, 'getItem' | 'setItem'>

function load(storage: Store): Saved {
  try {
    const v = JSON.parse(storage.getItem(KEY) ?? '{}') as Partial<Saved>
    return { off: v.off === true, asked: typeof v.asked === 'number' ? v.asked : 0, later: v.later && typeof v.later.version === 'string' && typeof v.later.at === 'number' ? v.later : null }
  } catch { return { off: false, asked: 0, later: null } }
}
/** When to ask and what the user said about it. */
export function updateSettings(storage: Store, now: () => number = Date.now) {
  const save = (o: Partial<Saved>) => { try { storage.setItem(KEY, JSON.stringify({ ...load(storage), ...o })) } catch { /* only convenience */ } }
  return {
    isOn: () => !load(storage).off,
    turn: (on: boolean) => save({ off: !on }),
    /** whether an app that stays open should look again; a clock that was set back does not stop it for ever */
    isDue() { const { off, asked } = load(storage), since = now() - asked; return !off && (since >= AGAIN || since < 0) },
    asked: () => save({ asked: now() }),
    lastAsked: () => load(storage).asked || null,
    later: (version: string) => save({ later: { version, at: now() } }),
    /** "Later" keeps quiet about this version for three days */
    isQuiet(version: string) { const l = load(storage).later; return l?.version === version && now() - l.at < 3 * DAY && now() >= l.at },
  }
}

const JUST = 'tab-editor.just-updated'
/** True once after an update: the app is then started with the file it was once opened with, which must not replace the song. */
export function justUpdated(storage: Pick<Storage, 'getItem' | 'removeItem'>): boolean {
  if (storage.getItem(JUST) === null) return false
  storage.removeItem(JUST)
  return true
}

export async function tauriUpdater(storage: Pick<Storage, 'setItem' | 'removeItem'>): Promise<Updater> {
  const [{ check }, { relaunch }, { invoke }] = await Promise.all([import('@tauri-apps/plugin-updater'), import('@tauri-apps/plugin-process'), import('@tauri-apps/api/core')])
  return {
    canInstall: () => invoke<boolean>('can_update'),
    async check() {
      const found = await check({ timeout: 15_000 })
      if (!found) return null
      return {
        version: found.version,
        async install(onProgress) {
          let size = 0, got = 0
          await found.download(e => {
            if (e.event === 'Started') { size = e.data.contentLength ?? 0; onProgress(size ? 0 : null) }
            else if (e.event === 'Progress') { got += e.data.chunkLength; onProgress(size ? Math.min(1, got / size) : null) }
          })
          onProgress(1)
          storage.setItem(JUST, '1')
          try { await found.install() } catch (e) { storage.removeItem(JUST); throw e }
          // on Windows the installer has already closed the app and starts it again
          await relaunch()
        },
      }
    },
  }
}
