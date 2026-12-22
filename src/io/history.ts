/**
 * Earlier versions of songs, kept on this computer. A version is the whole song; which ones stay gets
 * thinner with age, so that yesterday is still there without keeping every minute of it.
 */
export type Reason = 'edit' | 'save' | 'before' // while editing, on saving, before something replaced the song
export interface VersionInfo { id: string; song: string; at: number; reason: Reason; bars: number }
export interface Version extends VersionInfo { text: string }

export interface HistoryStore {
  /** newest first */
  list(song: string): Promise<VersionInfo[]>
  get(id: string): Promise<Version | null>
  put(v: Version): Promise<void>
  remove(ids: string[]): Promise<void>
  /** all versions of a song now belong to another name of it (an untitled song that got a file) */
  rename(from: string, to: string): Promise<void>
}

const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR
/** While editing, at most one version in this time. */
export const EVERY = 5 * MINUTE
const MOST = 60

const newest = <T extends { at: number }>(list: T[]): T[] => [...list].sort((a, b) => b.at - a.at)

/** The versions that may go: all of the last hour stay, then one an hour for a day, then one a day. */
export function tooMany(list: VersionInfo[], now: number): string[] {
  const seen = new Set<string>(), out: string[] = []
  newest(list).forEach(v => {
    const age = now - v.at, slot = age < HOUR ? v.id : age < DAY ? `h${Math.floor(v.at / HOUR)}` : `d${Math.floor(v.at / DAY)}`
    if (seen.size >= MOST || seen.has(slot)) out.push(v.id)
    seen.add(slot)
  })
  return out
}

export function memoryHistory(): HistoryStore {
  let all: Version[] = []
  return {
    list: async song => newest(all.filter(v => v.song === song)).map(({ text: _, ...v }) => v),
    get: async id => all.find(v => v.id === id) ?? null,
    put: async v => { all = [...all.filter(o => o.id !== v.id), v] },
    remove: async ids => { all = all.filter(v => !ids.includes(v.id)) },
    rename: async (from, to) => { all = all.map(v => (v.song === from ? { ...v, song: to } : v)) },
  }
}

/** In a database of its own: an older version of the app can still open the autosave. */
export function idbHistory(idb: IDBFactory | undefined = globalThis.indexedDB): HistoryStore {
  if (!idb) return memoryHistory()
  let db: Promise<IDBDatabase> | null = null
  const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
  const open = () => db ??= (() => {
    const r = idb.open('tab-editor-history', 1)
    r.onupgradeneeded = () => {
      // the texts are apart from the list, so that showing the list reads no songs
      r.result.createObjectStore('info', { keyPath: 'id' }).createIndex('song', 'song')
      r.result.createObjectStore('text')
    }
    return done(r).catch(e => { db = null; throw e })
  })()
  const change = async (act: (info: IDBObjectStore, text: IDBObjectStore) => void) => {
    const tx = (await open()).transaction(['info', 'text'], 'readwrite')
    act(tx.objectStore('info'), tx.objectStore('text'))
    await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error) })
  }
  const infos = async (song: string) => done((await open()).transaction('info').objectStore('info').index('song').getAll(song) as IDBRequest<VersionInfo[]>)
  return {
    list: async song => newest(await infos(song)),
    async get(id) {
      const tx = (await open()).transaction(['info', 'text'])
      const [info, text] = await Promise.all([done(tx.objectStore('info').get(id) as IDBRequest<VersionInfo | undefined>), done(tx.objectStore('text').get(id) as IDBRequest<string | undefined>)])
      return info && text !== undefined ? { ...info, text } : null
    },
    put: ({ text, ...info }) => change((i, t) => { i.put(info); t.put(text, info.id) }),
    remove: ids => change((i, t) => { for (const id of ids) { i.delete(id); t.delete(id) } }),
    async rename(from, to) { const list = await infos(from); if (list.length) await change(i => { for (const v of list) i.put({ ...v, song: to }) }) },
  }
}

const SONG = 'tab-editor.history-song'
/** Follows the open song and keeps versions of it. Nothing here may ever get in the way of editing: failures are only logged. */
export function createHistory(store: HistoryStore, deps: { storage: Pick<Storage, 'getItem' | 'setItem'>; newId(): string; now?(): number }) {
  const now = deps.now ?? Date.now
  let song = deps.storage.getItem(SONG) ?? `new:${deps.newId()}`, last = '', kept = 0
  let queue: Promise<unknown> = Promise.resolve()
  const later = (act: () => Promise<unknown>) => { queue = queue.then(act).catch(e => console.warn('tab.editor: history', e)); return queue }
  const name = (key: string) => { song = key; try { deps.storage.setItem(SONG, key) } catch { /* only the link to earlier versions is lost */ } }
  name(song)
  return {
    song: () => song,
    /** another song was opened; `path` when it is in a file */
    opened(path: string | null, text: string) {
      const from = song
      name(path ? `file:${path}` : `new:${deps.newId()}`)
      last = text
      kept = 0
      // a song that never got a file cannot be opened again, so nobody could get to its versions
      if (from.startsWith('new:')) void later(async () => store.remove((await store.list(from)).map(v => v.id)))
    },
    /** the restored song goes on */
    resumed(path: string | null, text: string) { if (path) name(`file:${path}`); last = text },
    /** the song was saved to a file, maybe for the first time */
    saved(path: string | null) {
      const to = path && `file:${path}`
      if (to && to !== song) { const from = song; name(to); if (from.startsWith('new:')) void later(() => store.rename(from, to)) }
    },
    /** keeps the song as it is now, unless it is the same as the last one kept or too soon after it */
    keep(text: string, bars: number, reason: Reason): Promise<unknown> {
      const at = now()
      if (text === last || (reason === 'edit' && kept && at - kept < EVERY && at >= kept)) return queue
      last = text
      kept = at
      const v: Version = { id: deps.newId(), song, at, reason, bars, text }
      return later(async () => {
        // the same song as the newest one kept, say after a restart
        const top = (await store.list(v.song))[0]
        if (top && (await store.get(top.id))?.text === text) return
        await store.put(v)
        await store.remove(tooMany(await store.list(v.song), at))
      })
    },
    list: () => queue.then(() => store.list(song)),
    get: (id: string) => store.get(id),
  }
}
export type History = ReturnType<typeof createHistory>
