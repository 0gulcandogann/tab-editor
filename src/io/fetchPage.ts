/** Getting a page or file from a link. Only the desktop app can: a browser may not read other sites. */
import { ImportError } from '../import/song'
import type { Invoke } from './ai'

export type FetchPage = (link: string) => Promise<Uint8Array>

/** Sites whose terms do not let apps take tabs from them. */
const CLOSED: [RegExp, string][] = [
  [/(^|\.)ultimate-guitar\.com$/i, 'Ultimate Guitar'], [/(^|\.)songsterr\.com$/i, 'Songsterr'],
]
export const isLink = (text: string) => /^\s*https?:\/\/\S+\s*$/i.test(text)

/** The address to ask for; throws with a message for the user when it cannot be used. */
export function checkLink(link: string): string {
  let url: URL
  try { url = new URL(link.trim()) } catch { throw new ImportError('This is not a link.') }
  if (url.protocol === 'http:') url.protocol = 'https:'
  if (url.protocol !== 'https:' || url.username || url.password) throw new ImportError('Only plain https links can be opened.')
  const closed = CLOSED.find(([host]) => host.test(url.hostname))
  if (closed) throw new ImportError(`${closed[1]} does not allow apps to read tabs from its site. Guitar Pro files and text you have can be opened here.`)
  return url.href
}

export function desktopFetch(invoke: Invoke): FetchPage {
  return async link => {
    const url = checkLink(link)
    try {
      const got = await invoke<ArrayBuffer | number[]>('fetch_page', { url })
      return new Uint8Array(got as ArrayBuffer)
    } catch (e) {
      throw new ImportError(e instanceof Error ? e.message : String(e))
    }
  }
}
