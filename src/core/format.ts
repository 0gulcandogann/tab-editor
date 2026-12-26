import { MAX_FRET, okWhammy } from './edits'
import type { Beat, Duration, Measure, Note, Placement, Score, Section, TimeSig, Tremolo, Voice, Whammy } from './model'

/** A .tabe file that cannot be opened; the message says why, in plain words. */
export class FormatError extends Error {
  override name = 'FormatError'
}

export const FILE_EXTENSION = '.tabe'
export const FORMAT_VERSION = 1
/** Far more than any song has. A file beyond this would only freeze the app, and again at every start. */
const MAX_BARS = 10_000, MAX_BEATS = 300_000, MAX_NAME = 300
const TOO_LONG = 'the song is too long to open'

export function serializeScore(score: Score): string {
  return JSON.stringify(score, null, 2) + '\n'
}

type Obj = Record<string, unknown>
const fail = (msg: string): never => { throw new FormatError(msg) }
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
const obj = (v: unknown, what: string): Obj => (isObj(v) ? v : fail(`${what} is not an object`))
const arr = (v: unknown, what: string): unknown[] => (Array.isArray(v) ? v : fail(`${what} is not a list`))
const str = (v: unknown, what: string): string => (typeof v === 'string' ? v : fail(`${what} is not text`))
const int = (v: unknown, what: string, min: number, max: number): number =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max ? (v as number) : fail(`${what} must be a whole number from ${min} to ${max}`)
const bool = (v: unknown) => v === true

const DURATIONS = [1, 2, 4, 8, 16, 32, 64]
const TIME_DENS = [1, 2, 4, 8, 16, 32]

function duration(v: unknown, where: string): Duration {
  const o = obj(v, `${where}: duration`)
  if (!DURATIONS.includes(o.value as number)) fail(`${where}: duration ${String(o.value)} is not a note value`)
  const d: Duration = { value: o.value as Duration['value'], dots: int(o.dots ?? 0, `${where}: dots`, 0, 2) as Duration['dots'] }
  if (o.tuplet !== undefined) {
    const t = obj(o.tuplet, `${where}: tuplet`)
    d.tuplet = { n: int(t.n, `${where}: tuplet`, 2, 16), of: int(t.of, `${where}: tuplet`, 1, 16) }
  }
  return d
}

function note(v: unknown, where: string, strings: number): Note {
  const o = obj(v, `${where}: note`)
  const n: Note = { string: int(o.string, `${where}: string`, 0, strings - 1), fret: int(o.fret, `${where}: fret`, 0, MAX_FRET) }
  for (const f of ['tieFromPrev', 'hammerPull', 'slideIn', 'vibrato', 'dead', 'ghost', 'letRing', 'harmonic', 'pinch', 'tap'] as const) if (bool(o[f])) n[f] = true
  if (o.slide !== undefined) {
    if (o.slide !== 'in' && o.slide !== 'out' && o.slide !== 'to-next') fail(`${where}: unknown slide "${String(o.slide)}"`)
    // files before slideIn existed wrote a slide into the note as slide: 'in'
    if (o.slide === 'in') n.slideIn = true
    else n.slide = o.slide as Note['slide']
  }
  if (n.harmonic) delete n.pinch
  const fretOf = (v: unknown, what: string) => int(obj(v, `${where}: ${what}`).fret, `${where}: ${what}`, 0, MAX_FRET)
  if (o.grace !== undefined) n.grace = { fret: fretOf(o.grace, 'grace note'), ...(bool((o.grace as Obj).slide) ? { slide: true } : {}) }
  if (o.trill !== undefined) n.trill = { fret: fretOf(o.trill, 'trill') }
  if (o.bend !== undefined) {
    const b = obj(o.bend, `${where}: bend`)
    const semis = typeof b.semitones === 'number' && b.semitones > 0 && b.semitones <= 4 ? b.semitones : fail(`${where}: bend must be 0–4 semitones`)
    n.bend = { semitones: semis, ...(bool(b.release) ? { release: true } : {}), ...(bool(b.pre) ? { pre: true } : {}) }
  }
  return n
}

function beat(v: unknown, where: string, strings: number): Beat {
  const o = obj(v, `${where}: beat`)
  const b: Beat = {
    id: str(o.id, `${where}: beat id`),
    duration: duration(o.duration, where),
    rest: bool(o.rest),
    notes: arr(o.notes ?? [], `${where}: notes`).map(n => note(n, where, strings)),
  }
  if (new Set(b.notes.map(n => n.string)).size !== b.notes.length) fail(`${where}: two notes on one string`)
  if (b.notes.length > 0) b.rest = false
  if (bool(o.palmMute)) b.palmMute = true
  if (o.tremolo !== undefined) b.tremolo = [8, 16, 32].includes(o.tremolo as number) ? (o.tremolo as Tremolo) : fail(`${where}: unknown tremolo picking`)
  if (o.whammy !== undefined) {
    const w = obj(o.whammy, `${where}: whammy bar`), move: Whammy = { semitones: w.semitones as number, ...(bool(w.back) ? { back: true } : {}) }
    if (typeof w.semitones !== 'number' || !okWhammy(move)) fail(`${where}: the whammy bar cannot move like that`)
    b.whammy = move
  }
  return b
}

function timeSig(v: unknown, where: string): TimeSig {
  const o = obj(v, `${where}: time signature`)
  const den = o.den as number
  if (!TIME_DENS.includes(den)) fail(`${where}: time signature ${String(o.num)}/${String(o.den)} is not valid`)
  return { num: int(o.num, `${where}: time signature`, 1, 32), den }
}

function measure(v: unknown, i: number, strings: number): Measure {
  const o = obj(v, `measure ${i + 1}`)
  const id = str(o.id, `measure ${i + 1}: id`)
  const where = `measure ${i + 1}`
  const voices: Voice[] = arr(o.voices, `${where}: voices`).map(vv => ({ beats: arr(obj(vv, `${where}: voice`).beats, `${where}: beats`).map(b => beat(b, where, strings)) }))
  if (voices.length === 0 || voices[0]!.beats.length === 0) fail(`${where} has no beats`)
  const m: Measure = { id, voices }
  if (o.timeSignature !== undefined) m.timeSignature = timeSig(o.timeSignature, where)
  return m
}

/** Reads a .tabe file. Every field is checked; a fresh Score is built, unknown fields are dropped. */
export function parseScore(text: string): Score {
  let raw: unknown
  try { raw = JSON.parse(text) } catch { fail('the file is not valid JSON') }
  return validateScore(raw)
}

/** Checks a song object (from a file, an importer or a plugin) and returns a fresh, valid copy. */
export function validateScore(raw: unknown): Score {
  const o = obj(raw, 'the file')
  if (typeof o.formatVersion === 'number' && o.formatVersion > FORMAT_VERSION) fail('the file was made by a newer version of tab.editor')
  if (o.formatVersion !== FORMAT_VERSION) fail('the file is not a tab.editor song (no formatVersion 1)')

  const tuning = arr(o.tuning, 'tuning').map(t => int(t, 'tuning', 0, 127))
  if (tuning.length < 1 || tuning.length > 10) fail('tuning must have 1 to 10 strings')
  const meta = isObj(o.meta) ? o.meta : {}
  const list = arr(o.measures, 'measures')
  if (list.length > MAX_BARS) fail(TOO_LONG)
  const measures = list.map((m, i) => measure(m, i, tuning.length))
  const sections: Section[] = arr(o.sections, 'sections').map((v, i) => {
    const s = obj(v, `section ${i + 1}`)
    const measureIds = arr(s.measureIds, `section ${i + 1}: measures`).map(id => str(id, `section ${i + 1}: measure id`))
    if (measureIds.length === 0) fail(`section ${i + 1} has no measures`)
    const name = str(s.name, `section ${i + 1}: name`).trim()
    if (!name) fail(`section ${i + 1} has no name`)
    return { id: str(s.id, `section ${i + 1}: id`), name: name.slice(0, MAX_NAME), measureIds }
  })
  const songOrder: Placement[] = arr(o.songOrder, 'song order').map((v, i) => {
    const p = obj(v, `placement ${i + 1}`)
    return { id: str(p.id, `placement ${i + 1}: id`), sectionId: str(p.sectionId, `placement ${i + 1}: section`), repeat: int(p.repeat, `placement ${i + 1}: repeat`, 1, 16) }
  })
  if (songOrder.length === 0) fail('the song order is empty')
  const lengths = new Map(sections.map(s => [s.id, s.measureIds.length]))
  if (songOrder.reduce((n, p) => n + (lengths.get(p.sectionId) ?? 0), 0) > MAX_BARS) fail(TOO_LONG)
  if (measures.reduce((n, m) => n + m.voices.reduce((k, v) => k + v.beats.length, 0), 0) > MAX_BEATS) fail(TOO_LONG)

  const ids = [...measures.map(m => m.id), ...sections.map(s => s.id), ...songOrder.map(p => p.id),
    ...measures.flatMap(m => m.voices.flatMap(v => v.beats.map(b => b.id)))]
  const seen = new Set<string>()
  for (const id of ids) {
    if (seen.has(id)) fail(`the id "${id}" is used twice`)
    seen.add(id)
  }
  // the editor assumes each measure belongs to exactly one section, once
  const owner = new Set<string>()
  for (const s of sections) for (const id of s.measureIds) {
    if (owner.has(id)) fail(`a measure is used twice (in section "${s.name}")`)
    owner.add(id)
  }
  const measureIds = new Set(measures.map(m => m.id))
  for (const s of sections) for (const id of s.measureIds) if (!measureIds.has(id)) fail(`section "${s.name}" points to a missing measure`)
  const sectionIds = new Set(sections.map(s => s.id))
  for (const p of songOrder) if (!sectionIds.has(p.sectionId)) fail('the song order points to a missing section')

  return {
    formatVersion: FORMAT_VERSION,
    meta: { title: typeof meta.title === 'string' ? meta.title : '', artist: typeof meta.artist === 'string' ? meta.artist : '' },
    tuning,
    capo: int(o.capo ?? 0, 'capo', 0, 24),
    keySignature: int(o.keySignature ?? 0, 'key signature', -7, 7),
    sections,
    measures,
    songOrder,
  }
}
