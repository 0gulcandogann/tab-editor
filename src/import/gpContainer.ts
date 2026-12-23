/** Opens the wrappings of newer Guitar Pro files: .gp is a zip, .gpx a compressed small file system. */
import { ImportError } from './song'

const DAMAGED = 'The file is damaged or not complete.'
/** Ten times the largest real song seen; a file that unpacks to more is damaged or made to fill the memory. */
const MAX_XML = 20_000_000
const ascii = (b: Uint8Array, from: number, len: number) => String.fromCharCode(...b.subarray(from, from + len))

/** The song's XML from a .gp or .gpx file, or null when it is neither. */
export async function gpXml(bytes: Uint8Array): Promise<string | null> {
  const head = ascii(bytes, 0, 4)
  let xml: Uint8Array | null
  if (head === 'PK\x03\x04') xml = await fromZip(bytes, 'content/score.gpif')
  else if (head === 'BCFZ' || head === 'BCFS') xml = fromFileSystem(head === 'BCFZ' ? unpack(bytes) : bytes.subarray(4), 'score.gpif')
  else return null
  if (!xml) throw new ImportError('There is no Guitar Pro song in this file.')
  return new TextDecoder().decode(xml)
}

async function fromZip(b: Uint8Array, name: string): Promise<Uint8Array | null> {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength)
  // the directory at the end says where the files are
  let end = b.length - 22
  while (end >= 0 && end > b.length - 65_600 && v.getUint32(end, true) !== 0x06054b50) end--
  if (end < 0 || v.getUint32(end, true) !== 0x06054b50) throw new ImportError(DAMAGED)
  let at = v.getUint32(end + 16, true)
  for (let n = v.getUint16(end + 10, true); n > 0; n--) {
    if (at + 46 > b.length || v.getUint32(at, true) !== 0x02014b50) throw new ImportError(DAMAGED)
    const method = v.getUint16(at + 10, true), packed = v.getUint32(at + 20, true), size = v.getUint32(at + 24, true), nameLen = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true)
    if (ascii(b, at + 46, nameLen).replace(/\\/g, '/').toLowerCase() === name) {
      if (size > MAX_XML || local + 30 > b.length) throw new ImportError(DAMAGED)
      const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true)
      if (from + packed > b.length) throw new ImportError(DAMAGED)
      const data = b.slice(from, from + packed)
      if (method === 0) return data
      if (method !== 8) throw new ImportError('The file is packed in a way that is not known here.')
      return inflate(data)
    }
    at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true)
  }
  return null
}

async function inflate(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const unpacker = new DecompressionStream('deflate-raw'), writer = unpacker.writable.getWriter(), reader = unpacker.readable.getReader()
  // a damaged file makes these fail too; reading reports it
  writer.write(data).catch(() => {})
  writer.close().catch(() => {})
  const parts: Uint8Array[] = []
  let size = 0
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      if ((size += value.length) > MAX_XML) throw new Error('too large')
    }
  } catch { throw new ImportError(DAMAGED) }
  const out = new Uint8Array(size)
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** The compression of .gpx: bits, highest first; either a few plain bytes or a copy of earlier output. */
function unpack(b: Uint8Array): Uint8Array {
  const want = new DataView(b.buffer, b.byteOffset, b.byteLength).getUint32(4, true)
  if (want > MAX_XML) throw new ImportError(DAMAGED)
  const out = new Uint8Array(want)
  let bit = 64, n = 0
  const one = () => { const v = (b[bit >> 3]! >> (7 - (bit & 7))) & 1; bit++; return v }
  const high = (count: number) => { let v = 0; for (let i = 0; i < count; i++) v = (v << 1) | one(); return v }
  const low = (count: number) => { let v = 0; for (let i = 0; i < count; i++) v |= one() << i; return v }
  while (n < want && bit < b.length * 8 - 8) {
    if (one()) {
      const size = high(4), back = low(size), len = Math.min(low(size), back)
      if (back > n) throw new ImportError(DAMAGED)
      for (let i = 0, from = n - back; i < len && n < want; i++) out[n++] = out[from + i]!
      if (!len) break
    } else for (let i = low(2); i > 0 && n < want; i--) out[n++] = high(8)
  }
  if (ascii(out, 0, 4) !== 'BCFS') throw new ImportError(DAMAGED)
  return out.subarray(4, n)
}

const SECTOR = 0x1000
/** A file of the file system inside a .gpx: an entry holds its name, size and the numbers of its sectors. */
function fromFileSystem(b: Uint8Array, name: string): Uint8Array | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength), int = (at: number) => (at + 4 <= b.length ? v.getInt32(at, true) : 0)
  for (let entry = SECTOR; entry + 0x98 < b.length; entry += SECTOR) {
    if (int(entry) !== 2 || ascii(b, entry + 4, 127).split('\0')[0]!.toLowerCase() !== name) continue
    const size = int(entry + 0x8c)
    if (size < 0 || size > b.length) throw new ImportError(DAMAGED)
    const out = new Uint8Array(size)
    let at = 0
    for (let k = entry + 0x94, sector = int(k); sector > 0 && at < size; k += 4, sector = int(k)) {
      const part = b.subarray(sector * SECTOR, Math.min((sector + 1) * SECTOR, sector * SECTOR + size - at))
      if (!part.length) throw new ImportError(DAMAGED)
      out.set(part, at)
      at += part.length
    }
    if (at < size) throw new ImportError(DAMAGED)
    return out
  }
  return null
}
