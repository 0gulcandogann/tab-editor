/** Where riffs are kept: a database of its own on this computer. */
export interface Riff { id: string; name: string; at: number; /** the riff as a .tabe song */ text: string }
export interface RiffStore {
  /** newest first */
  list(): Promise<Riff[]>
  put(r: Riff): Promise<void>
  remove(id: string): Promise<void>
}

export function memoryRiffs(): RiffStore {
  const all = new Map<string, Riff>()
  return { list: async () => [...all.values()].sort((a, b) => b.at - a.at), put: async r => { all.set(r.id, { ...r }) }, remove: async id => { all.delete(id) } }
}

/** Without a database everything is refused: a riff that would be gone after a restart must not look kept. */
export function idbRiffs(idb: IDBFactory | undefined = globalThis.indexedDB): RiffStore {
  let db: Promise<IDBDatabase> | null = null
  const done = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
  const open = () => db ??= (async () => {
    if (!idb) throw new Error('there is no storage')
    const r = idb.open('tab-editor-riffs', 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('riffs', { keyPath: 'id' }) }
    return done(r)
  })().catch(e => { db = null; throw e })
  const change = async (act: (s: IDBObjectStore) => void) => {
    const tx = (await open()).transaction('riffs', 'readwrite')
    act(tx.objectStore('riffs'))
    await new Promise<void>((ok, no) => { tx.oncomplete = () => ok(); tx.onerror = tx.onabort = () => no(tx.error) })
  }
  return {
    list: async () => (await done((await open()).transaction('riffs').objectStore('riffs').getAll() as IDBRequest<Riff[]>)).sort((a, b) => b.at - a.at),
    put: r => change(s => { s.put(r) }),
    remove: id => change(s => { s.delete(id) }),
  }
}
