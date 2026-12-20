/** Where the current song is kept between visits. */
export interface Autosave {
  load(): Promise<string | null>
  save(text: string): Promise<void>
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
  if (!idb) return { load: async () => null, save: async () => {} }
  let db: Promise<IDBDatabase> | null = null
  const open = () => {
    if (!db) {
      const r = idb.open(DB, 1)
      r.onupgradeneeded = () => r.result.createObjectStore(STORE)
      db = request(r)
    }
    return db
  }
  return {
    async load() {
      const d = await open()
      const v = await request(d.transaction(STORE, 'readonly').objectStore(STORE).get(KEY))
      return typeof v === 'string' ? v : null
    },
    async save(text) {
      const d = await open()
      const tx = d.transaction(STORE, 'readwrite')
      tx.objectStore(STORE).put(text, KEY)
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve()
        tx.onerror = () => reject(tx.error)
        tx.onabort = () => reject(tx.error)
      })
    },
  }
}

export function memoryAutosave(initial: string | null = null): Autosave & { text: string | null } {
  const a = {
    text: initial,
    load: async () => a.text,
    save: async (t: string) => { a.text = t },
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
