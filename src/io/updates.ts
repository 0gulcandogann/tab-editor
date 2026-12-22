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

const KEY = 'tab-editor.updates', DAY = 24 * 60 * 60 * 1000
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
    /** at most once a day; a clock that was set back does not stop it for ever */
    isDue() { const { off, asked } = load(storage), since = now() - asked; return !off && (since >= DAY || since < 0) },
    asked: () => save({ asked: now() }),
    later: (version: string) => save({ later: { version, at: now() } }),
    /** "Later" keeps quiet about this version for three days */
    isQuiet(version: string) { const l = load(storage).later; return l?.version === version && now() - l.at < 3 * DAY && now() >= l.at },
  }
}

export async function tauriUpdater(): Promise<Updater> {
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
          await found.downloadAndInstall(e => {
            if (e.event === 'Started') { size = e.data.contentLength ?? 0; onProgress(size ? 0 : null) }
            else if (e.event === 'Progress') { got += e.data.chunkLength; onProgress(size ? Math.min(1, got / size) : null) }
          })
          // on Windows the installer has already closed the app and starts it again
          await relaunch()
        },
      }
    },
  }
}
