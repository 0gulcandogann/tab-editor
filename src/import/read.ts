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
  const song = readTextTab(text)
  if (!song) throw new ImportError('No tab was found in it. A tab needs at least four lines like e|--3--5--|.')
  return song
}

function checked(song: ImportedSong): ImportedSong {
  if (!song.tracks.some(t => !t.drums && t.bars.length)) throw new ImportError('There is no track with strings in it, so there is no tab to open.')
  return song
}
