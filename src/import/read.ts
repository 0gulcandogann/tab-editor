/** Opens a file of any kind that can be imported. */
import { gpXml } from './gpContainer'
import { readGp345 } from './gp345'
import { readGpif } from './gpif'
import { ImportError, type ImportedSong } from './song'
import { readTextTab } from './textTab'

/** File types for a picker. */
export const IMPORT_TYPES = ['.gp', '.gpx', '.gp5', '.gp4', '.gp3', '.txt', '.tab']

/** The kind is told from the content: names are often wrong. */
export async function readImport(bytes: Uint8Array): Promise<ImportedSong> {
  const old = readGp345(bytes)
  if (old) return checked(old)
  const xml = await gpXml(bytes)
  if (xml !== null) return checked(readGpif(xml))
  if (bytes.subarray(0, 4000).includes(0)) throw new ImportError('This kind of file cannot be opened. It can be text tab or a Guitar Pro file (.gp, .gpx, .gp5, .gp4, .gp3).')
  let text: string
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes) } catch { text = new TextDecoder('windows-1252').decode(bytes) }
  const song = /^\s*(?:<!doctype html|<html|<\?xml[^>]*>\s*<!doctype html)/i.test(text) ? readPage(text) : readTextTab(text)
  if (!song) throw new ImportError('No tab was found in it. A tab needs at least four lines like e|--3--5--|.')
  return song
}

/** The tab in a web page: its preformatted text, or else all of its text. */
function readPage(html: string): ImportedSong | null {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  doc.querySelectorAll('script, style, noscript, template, nav, header, footer').forEach(e => e.remove())
  const BLOCK = /^(address|article|blockquote|br|dd|div|dl|dt|figure|form|h[1-6]|hr|li|main|ol|p|pre|section|table|tr|ul)$/i
  const text = (n: Node, pre: boolean): string => {
    if (n.nodeType === 3) return pre ? n.nodeValue! : n.nodeValue!.replace(/\s*\n\s*/g, ' ')
    const e = n as Element, block = BLOCK.test(e.tagName ?? '')
    const inner = [...n.childNodes].map(c => text(c, pre || /^(pre|textarea)$/i.test(e.tagName ?? '') || /white-space:\s*pre/i.test(e.getAttribute?.('style') ?? ''))).join('')
    return block ? `\n${inner}\n` : inner
  }
  // a page may show each line, or each string, in an element of its own: empty lines in between do not count
  const tidy = (s: string) => s.replace(/\u00a0/g, ' ').replace(/[ \t]+\n/g, '\n')
  const parts = [...doc.querySelectorAll('pre, textarea')].map(e => tidy(text(e, true))), all = tidy(text(doc.body, false))
  const song = readTextTab(parts.join('\n\n')) ?? readTextTab(all) ?? readTextTab(all.replace(/\n{2}(?=.*-)/g, '\n'))
  const title = doc.querySelector('h1')?.textContent?.trim() || doc.title.trim()
  if (song && title) { song.title = title.slice(0, 120); song.artist = '' }
  return song
}

function checked(song: ImportedSong): ImportedSong {
  if (!song.tracks.some(t => !t.drums && t.bars.length)) throw new ImportError('There is no track with strings in it, so there is no tab to open.')
  return song
}
