/**
 * Reads the binary files of Guitar Pro 3, 4 and 5. There is no official description; the order of the
 * fields is as the open-source community has written it down. Whatever is not kept still has to be
 * read past correctly, because nothing in the file says where the next part begins.
 */
import { MAX_FRET } from '../core/edits'
import type { Beat, Duration, Note, TimeSig, Tremolo } from '../core/model'
import { ImportError, MAX_BARS, MAX_BEATS, TOO_MANY, whammyMove, type ImportedBar, type ImportedSong, type ImportedTrack } from './song'

const DAMAGED = 'The file is damaged or not complete.'

class Reader {
  at = 0
  private v: DataView
  private latin = new TextDecoder('windows-1252')
  private utf8 = new TextDecoder('utf-8', { fatal: true })
  constructor(private b: Uint8Array) { this.v = new DataView(b.buffer, b.byteOffset, b.byteLength) }
  private take(n: number) { const at = this.at; if (n < 0 || at + n > this.b.length) throw new ImportError(DAMAGED); this.at += n; return at }
  get done() { return this.at >= this.b.length }
  skip(n: number) { this.take(n) }
  byte() { return this.b[this.take(1)]! }
  signed() { return this.v.getInt8(this.take(1)) }
  short() { return this.v.getInt16(this.take(2), true) }
  int() { return this.v.getInt32(this.take(4), true) }
  private chars(from: number, n: number) {
    const part = this.b.subarray(from, from + n)
    let text: string
    try { text = this.utf8.decode(part) } catch { text = this.latin.decode(part) } // newer versions write UTF-8
    return text.replace(/\0+$/, '')
  }
  /** a length byte and a field of a fixed size */
  fixed(size: number) { const n = this.byte(), from = this.take(size); return this.chars(from, Math.min(n, size)) }
  /** an int that counts the length byte too, the length byte and the text */
  text() { const size = this.int(); if (size <= 0) return ''; const n = this.byte(), from = this.take(size - 1); return this.chars(from, Math.min(n, size - 1)) }
  /** an int with the length and the text */
  long() { const n = this.int(), from = this.take(n); return this.chars(from, n) }
}

interface Head { time: TimeSig; marker?: string; repeatStart?: boolean; repeatEnd?: number; endings?: number[] }
type NewBeat = Omit<Beat, 'id'> & { empty: boolean }

/** The song, or null when the file is not one of these. */
export function readGp345(bytes: Uint8Array): ImportedSong | null {
  const r = new Reader(bytes)
  if (bytes.length < 31) return null
  const name = r.fixed(30), m = /^FICHIER GUITARE? PRO [vL](\d)\.(\d+)/.exec(name)
  if (!m) return null
  const major = Number(m[1]), first5 = major === 5 && Number(m[2]) === 0
  if (major < 3 || major > 5) throw new ImportError(`Files of Guitar Pro ${major} cannot be opened. Save the song in a newer version first.`)

  // ---- the head of the song ----
  const title = r.text()
  r.text() // subtitle
  const artist = r.text()
  for (let i = major === 5 ? 6 : 5; i > 0; i--) r.text() // album, words, (music,) copyright, tab, instructions
  for (let n = r.int(); n > 0; n--) r.text() // notices
  if (major < 5) r.byte() // triplet feel
  if (major >= 4) { r.int(); for (let i = 0; i < 5; i++) { r.int(); r.long() } } // lyrics
  if (major === 5) {
    if (!first5) r.skip(19) // master effect
    r.skip(30) // page setup
    for (let i = 0; i < 11; i++) r.text() // its texts, and the name of the tempo
  }
  r.int() // tempo
  if (major === 5 && !first5) r.byte()
  let key = major === 5 ? r.signed() : r.int()
  if (major === 5) r.int()
  else if (major === 4) r.signed()
  r.skip(64 * 12) // midi channels
  if (major === 5) r.skip(19 * 2 + 4) // directions, reverb
  const barCount = r.int(), trackCount = r.int()
  if (barCount < 1 || trackCount < 1 || trackCount > 512) throw new ImportError(DAMAGED)
  if (barCount > MAX_BARS) throw new ImportError(`It has ${barCount} bars; at most ${MAX_BARS} can be opened.`)

  // ---- what all tracks share ----
  const heads: Head[] = []
  let time: TimeSig = { num: 4, den: 4 }, given = 0
  for (let i = 0; i < barCount; i++) {
    if (major === 5 && i) r.skip(1)
    const f = r.byte(), h: Head = { time }
    let { num, den } = time
    if (f & 0x01) num = r.signed()
    if (f & 0x02) den = r.signed()
    if (num >= 1 && num <= 32 && [1, 2, 4, 8, 16, 32].includes(den)) h.time = time = { num, den }
    if (f & 0x04) { h.repeatStart = true; given = 0 }
    if (f & 0x08) h.repeatEnd = Math.max(2, r.signed() + (major === 5 ? 0 : 1))
    const ending = () => {
      const v = r.byte()
      // up to version 4 the number of the last round, from 5 on a bit for each round
      const bits = major === 5 ? v : ((1 << Math.min(8, v)) - 1) & ~given
      given |= bits
      const rounds = [1, 2, 3, 4, 5, 6, 7, 8].filter(n => bits & (1 << (n - 1)))
      if (rounds.length) h.endings = rounds
    }
    if (f & 0x10 && major < 5) ending()
    if (f & 0x20) { const text = r.text().trim(); r.skip(4); if (text) h.marker = text.slice(0, 60) }
    if (f & 0x40) { const root = r.signed(); r.signed(); if (!i) key = root }
    if (major === 5) {
      if (f & 0x10) ending()
      if (f & 0x03) r.skip(4) // beams
      if (!(f & 0x10)) r.skip(1)
      r.byte() // triplet feel
    }
    heads.push(h)
  }

  const tracks: ImportedTrack[] = []
  for (let i = 0; i < trackCount; i++) {
    if (major === 5 && (!i || first5)) r.skip(1)
    const f = r.byte(), trackName = r.fixed(40).trim(), strings = r.int(), all = Array.from({ length: 7 }, () => r.int())
    r.int() // port
    const channel = r.int()
    r.skip(8) // effect channel, frets
    const capo = r.int()
    r.skip(4) // colour
    if (major === 5) { r.skip(first5 ? 44 : 49); if (!first5) { r.text(); r.text() } }
    if (strings < 1 || strings > 7) throw new ImportError(DAMAGED)
    const tuning = all.slice(0, strings)
    tracks.push({ name: trackName || `Track ${i + 1}`, tuning, capo: Math.min(24, Math.max(0, capo)), drums: !!(f & 1) || channel === 10 || tuning.some(t => t < 0 || t > 127), bars: [], leftOut: new Set() })
  }
  if (major === 5) r.skip(first5 ? 2 : 1)

  // ---- the bars ----
  /** the last fret on each string, for ties, by track */
  let total = 0
  const sounding = tracks.map(() => new Map<number, number>())
  for (const head of heads) tracks.forEach((track, t) => {
    const voices: NewBeat[][] = []
    for (let voice = 0; voice < (major === 5 ? 2 : 1); voice++) {
      const beats: NewBeat[] = []
      // the second voice has its own ties
      const frets = voice ? new Map(sounding[t]) : sounding[t]!
      for (let n = r.int(); n > 0; n--) {
        if (++total > MAX_BEATS) throw new ImportError(TOO_MANY)
        beats.push(readBeat(track, frets))
      }
      voices.push(beats)
    }
    if (major === 5 && !r.done) r.byte() // line break; missing after the very last bar
    if (voices[1]?.some(b => b.notes.length)) track.leftOut.add('a second voice')
    const beats = voices[0]!.every(b => b.empty) ? [] : voices[0]!.map(({ empty: _, ...b }) => b)
    const bar: ImportedBar = { ...head, time: { ...head.time }, beats }
    track.bars.push(bar)
  })
  return { title, artist, keySignature: Math.abs(key) <= 7 ? key : 0, tracks: tracks.map(t => (t.drums ? { ...t, bars: [] } : t)), hints: [] }

  function readBeat(track: ImportedTrack, frets: Map<number, number>): NewBeat {
    const f = r.byte(), status = f & 0x40 ? r.byte() : 1, left = track.leftOut
    const length = r.signed()
    const duration: Duration = { value: Math.min(64, 2 ** Math.max(0, length + 2)) as Duration['value'], dots: f & 1 ? 1 : 0 }
    if (length > 4) left.add('notes shorter than 64ths')
    if (f & 0x20) { const n = r.int(), of = n === 3 ? 2 : n < 8 ? 4 : 8; if (n >= 3 && n <= 13 && n !== 4 && n !== 8) duration.tuplet = { n, of } }
    if (f & 0x02) readChord()
    if (f & 0x04) r.text()
    const { all, whammy } = f & 0x08 ? readBeatEffects(left) : { all: {}, whammy: undefined }
    if (f & 0x10) readMixTable()
    const strings = r.byte(), notes: Note[] = []
    let palmMute = false, tremolo: Tremolo | undefined
    for (let s = 0; s < 7; s++) if (strings & (1 << (6 - s))) {
      const got = readNote(s, frets, left)
      palmMute ||= got.palmMute
      tremolo ??= got.tremolo
      if (s >= track.tuning.length || track.drums) continue
      if (got.note.fret > MAX_FRET) { left.add(`notes above fret ${MAX_FRET}`); continue }
      notes.push({ ...got.note, ...all })
    }
    if (major === 5 && r.short() & 0x0800) r.byte()
    return { duration, rest: !notes.length, notes, ...(palmMute && notes.length ? { palmMute: true } : {}), ...(tremolo && notes.length ? { tremolo } : {}), ...(whammy && notes.length ? { whammy } : {}), empty: status === 0 && !notes.length }
  }

  function readChord() {
    if (!r.byte()) { r.text(); if (r.int()) r.skip(24) } else r.skip(major === 3 ? 124 : 106)
  }

  /** What a beat effect does to all its notes. */
  function readBeatEffects(left: Set<string>): { all: Partial<Note>; whammy: Beat['whammy'] } {
    const f = r.byte(), f2 = major >= 4 ? r.byte() : 0, all: Partial<Note> = {}
    let whammy: Beat['whammy']
    if (f & (major === 3 ? 0x03 : 0x02)) all.vibrato = true
    if (f & 0x20) {
      const slap = r.byte()
      if (slap === 1) all.tap = true
      else if (slap) left.add('slapping and popping')
      // version 3 has the depth of a dip here
      if (major === 3) { const dip = r.int(); if (!slap) whammy = whammyMove([0, -Math.abs(dip) / 50, 0]) }
    }
    if (f2 & 0x04) whammy = whammyMove(curve())
    if (f & 0x40) r.skip(2) // stroke
    if (f2 & 0x02) r.byte() // pick stroke
    if (major === 3 && f & 0x0c) all.harmonic = true
    return { all, whammy }
  }

  /** The points of a bend or of the whammy bar, in semitones. */
  function curve(): number[] {
    r.signed()
    r.int()
    const points: number[] = []
    for (let n = r.int(); n > 0; n--) { r.int(); points.push(r.int() / 50); r.byte() }
    return points
  }

  function bend(): Note['bend'] {
    const points = curve()
    const most = Math.max(0, ...points), first = points[0] ?? 0, last = points[points.length - 1] ?? 0
    if (most <= 0) return undefined
    return { semitones: Math.min(4, Math.max(0.5, Math.round(most * 2) / 2)), ...(last < most ? { release: true } : {}), ...(first > 0 ? { pre: true } : {}) }
  }

  function readMixTable() {
    r.signed()
    if (major === 5) r.skip(16)
    const values = Array.from({ length: 6 }, () => r.signed())
    if (major === 5) r.text()
    const tempo = r.int()
    for (const v of values) if (v >= 0) r.signed()
    if (tempo >= 0) { r.signed(); if (major === 5 && !first5) r.byte() }
    if (major >= 4) r.signed()
    if (major === 5) { r.signed(); if (!first5) { r.text(); r.text() } }
  }

  function readNote(string: number, frets: Map<number, number>, left: Set<string>): { note: Note; palmMute: boolean; tremolo?: Tremolo } {
    const f = r.byte(), note: Note = { string, fret: 0 }
    let palmMute = false, tremolo: Tremolo | undefined
    if (f & 0x04) note.ghost = true
    const type = f & 0x20 ? r.byte() : 1
    if (f & 0x01 && major < 5) r.skip(2)
    if (f & 0x10) r.signed()
    if (f & 0x20) {
      const fret = Math.max(0, r.signed())
      note.fret = type === 2 ? frets.get(string) ?? fret : fret
      if (type === 2) note.tieFromPrev = true
      else if (type === 3) note.dead = true
      frets.set(string, note.fret)
    }
    if (f & 0x80) r.skip(2)
    if (major === 5) { if (f & 0x01) r.skip(8); r.byte() }
    if (!(f & 0x08)) return { note, palmMute }

    const e = r.byte(), e2 = major >= 4 ? r.byte() : 0
    if (e & 0x01) { const b = bend(); if (b) note.bend = b }
    if (e & 0x10) { // fret, loudness, how it goes on (1 = slide), length, and from version 5 on marks
      const fret = r.signed()
      r.byte()
      const on = r.byte()
      r.byte()
      const dead = major === 5 && !!(r.byte() & 1)
      if (!dead && fret >= 0 && fret <= MAX_FRET) note.grace = { fret, ...(on === 1 ? { slide: true } : {}) }
      else left.add('dead grace notes')
    }
    if (e & 0x02) note.hammerPull = true
    if (e & 0x08) note.letRing = true
    if (major === 3) { if (e & 0x04) note.slide = 'to-next'; return { note, palmMute } }
    if (e2 & 0x02) palmMute = true
    if (e2 & 0x40) note.vibrato = true
    if (e2 & 0x04) tremolo = ({ 1: 8, 2: 16, 3: 32 } as Record<number, Tremolo>)[r.byte()] ?? 16
    if (e2 & 0x08) {
      // version 4 has one slide by number, version 5 a bit for each kind
      const v = r.signed(), bits = major === 5 ? v : ({ 1: 1, 2: 2, 3: 4, 4: 8, [-1]: 16, [-2]: 32 } as Record<number, number>)[v] ?? 0
      if (bits & 3) note.slide = 'to-next'
      else if (bits & 12) note.slide = 'out'
      if (bits & 48) note.slideIn = true
    }
    if (e2 & 0x10) {
      const kind = r.signed()
      if (major === 5) r.skip(kind === 2 ? 3 : kind === 3 ? 1 : 0)
      if (kind === 4 || kind === 5) note.pinch = true
      else note.harmonic = true
    }
    if (e2 & 0x20) { const fret = r.signed(); r.byte(); if (fret >= 0 && fret <= MAX_FRET) note.trill = { fret }; else left.add('trills') }
    return { note, palmMute, ...(tremolo ? { tremolo } : {}) }
  }
}
