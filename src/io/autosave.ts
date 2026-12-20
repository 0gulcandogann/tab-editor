/** Where the current song is kept between visits. */
export interface Autosave {
  load(): Promise<string | null>
  save(text: string): Promise<void>
  /** keeps a copy of an autosave that could not be restored */
  backup(text: string): Promise<void>
}

export const AUTOSAVE_MS = 300
const DB = 'tab-editor', STORE = 'autosave', KEY = 'current'

function request<T>(r: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })
}

/** IndexedDB autosave. Without IndexedDB (private mode, old browsers) it keeps nothing. */
export function idbAutosave(idb: IDBFactory | undefined = globalThis.indexedDB): Autosave {
  if (!idb) return { load: async () => null, save: async () => {}, backup: async () => {} }
  let db: Promise<IDBDatabase> | null = null
  const open = () => {
    if (!db) {
      const r = idb.open(DB, 1)
      r.onupgradeneeded = () => r.result.createObjectStore(STORE)
      // a failed or lost connection is opened again next time
      db = request(r).catch(e => { db = null; throw e })
    }
    return db
  }
  const put = async (key: string, text: string) => {
    try {
      const d = await open()
      const tx = d.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(text, key)
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      })
    } catch (e) {
      db = null
      throw e
    }
  }
  return {
    async load() {
      const d = await open()
      const v = await request(d.transaction(STORE, 'readonly').objectStore(STORE).get(KEY))
      return typeof v === 'string' ? v : null
    },
    save: text => put(KEY, text),
    backup: text => put(`backup-${Date.now()}`, text),
  }
}

export function memoryAutosave(initial: string | null = null): Autosave & { text: string | null; backupText: string | null } {
  const a = {
    text: initial,
    backupText: null as string | null,
    load: async () => a.text,
    save: async (t: string) => { a.text = t },
    backup: async (t: string) => { a.backupText = t },
  }
  return a
}

/** Calls fn once `ms` after the last call; flush() runs a pending call now. */
export function debounce(fn: () => void, ms: number): { (): void; flush(): void } {
  let timer: ReturnType<typeof setTimeout> | null = null
  const run = () => { timer = null; fn() }
  const d = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(run, ms)
  }
  d.flush = () => {
    if (!timer) return
    clearTimeout(timer)
    run()
  }
  return d
}
