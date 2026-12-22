/**
 * What the AI is asked to return when it reads tab from an image, and how that answer becomes bars
 * of the song. A wrong or impossible answer is refused as a whole: nothing half-read gets in.
 */
import { MAX_FRET, type Edit } from '../../core/edits'
import { newId, type Beat, type DurationValue, type Measure, type Note, type Score } from '../../core/model'

const DURATIONS = ['1/1', '1/2', '1/4', '1/8', '1/16', '1/32'] as const
const TECHNIQUES = ['hammer', 'pull', 'slide', 'slideIn', 'slideOut', 'release', 'prebend', 'vibrato', 'dead', 'ghost', 'letRing', 'harmonic', 'tie'] as const
/** Bend amounts as written over a bend arrow, and their size in semitones. */
const BENDS = { none: 0, '1/4': 0.5, '1/2': 1, full: 2, '1 1/2': 3, '2': 4 } as const
type BendAmount = keyof typeof BENDS

export interface TabAnswer {
  readable: boolean
  reason: string | null
  /** high → low, note names such as "D", "C#", "Eb" */
  tuning: string[] | null
  timeSignature: { num: number; den: number } | null
  bars: {
    beats: {
      duration: (typeof DURATIONS)[number]
      dotted: boolean
      triplet: boolean
      rest: boolean
      palmMute: boolean
      /** string 1 is the highest string */
      /** `bend` is required in the schema; a missing one reads as 'none' */
      notes: { string: number; fret: number; bend?: BendAmount; techniques: (typeof TECHNIQUES)[number][] }[]
    }[]
  }[]
  confidence: 'high' | 'medium' | 'low'
}

export const obj = (properties: Record<string, object>, nullable = false) => ({
  type: nullable ? ['object', 'null'] : 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
})

/** The beats of one bar, shared by the image and the video answers. */
export const BEATS_SCHEMA: object = {
  type: 'array',
  items: obj({
    duration: { type: 'string', enum: [...DURATIONS] },
    dotted: { type: 'boolean' },
    triplet: { type: 'boolean' },
    rest: { type: 'boolean' },
    palmMute: { type: 'boolean' },
    notes: {
      type: 'array',
      items: obj({
        string: { type: 'integer', description: '1 is the highest (thinnest) string' },
        fret: { type: 'integer' },
        bend: { type: 'string', enum: Object.keys(BENDS), description: 'the amount written over a bend arrow; "none" when the note does not bend' },
        techniques: { type: 'array', items: { type: 'string', enum: [...TECHNIQUES] } },
      }),
    },
  }),
}

/** Strict JSON Schema for the answer, the same for every provider. */
export const TAB_SCHEMA: object = obj({
  readable: { type: 'boolean', description: 'false when the image holds no guitar tab that can be read' },
  reason: { type: ['string', 'null'], description: 'why it could not be read, when readable is false' },
  tuning: { type: ['array', 'null'], items: { type: 'string' }, description: 'string names from the highest to the lowest string, if shown' },
  timeSignature: obj({ num: { type: 'integer' }, den: { type: 'integer' } }, true),
  bars: {
    type: 'array',
    items: obj({
      beats: BEATS_SCHEMA,
    }),
  },
  confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
})

/** A problem with the answer; the message is shown to the user. */
export class AnswerError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'AnswerError'
  }
}

export const UNREADABLE = 'The answer from the AI could not be read.'
export const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
export const isInt = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v)

type Beats = TabAnswer['bars'][number]['beats']

/** Whether a value has the shape BEATS_SCHEMA asks for. */
export function isBeats(v: unknown): v is Beats {
  return Array.isArray(v) && v.every(b => isObj(b) && DURATIONS.includes(b.duration as never)
    && typeof b.dotted === 'boolean' && typeof b.triplet === 'boolean' && typeof b.rest === 'boolean' && typeof b.palmMute === 'boolean'
    && Array.isArray(b.notes) && b.notes.every(n => isObj(n) && isInt(n.string) && isInt(n.fret) && Array.isArray(n.techniques)
      && (n.bend === undefined || Object.hasOwn(BENDS, n.bend as string)) && n.techniques.every(t => TECHNIQUES.includes(t as never))))
}

/** Why a bar cannot be played as written (e.g. "has fret 30, …"), or null when it can. */
export function barProblem(beats: Beats, strings: number): string | null {
  for (const b of beats) {
    if (!b.rest && b.notes.length === 0) return 'has a beat with no notes.'
    const seen = new Set<number>()
    for (const n of b.notes) {
      if (n.string < 1 || n.string > strings) return `has a note on string ${n.string}.`
      if (n.fret < 0 || n.fret > MAX_FRET) return `has fret ${n.fret}, which is past fret ${MAX_FRET}.`
      if (seen.has(n.string)) return `has two notes on string ${n.string} at once.`
      seen.add(n.string)
    }
  }
  return null
}

/** Checks the shape of an answer; throws AnswerError when it is not one. */
export function parseAnswer(raw: unknown): TabAnswer {
  const fail = (): never => { throw new AnswerError(UNREADABLE) }
  if (!isObj(raw) || typeof raw.readable !== 'boolean') return fail()
  const a = raw
  if (a.reason !== null && a.reason !== undefined && typeof a.reason !== 'string') fail()
  if (a.tuning !== null && a.tuning !== undefined && !(Array.isArray(a.tuning) && a.tuning.every(t => typeof t === 'string'))) fail()
  if (a.timeSignature !== null && a.timeSignature !== undefined && !(isObj(a.timeSignature) && isInt(a.timeSignature.num) && isInt(a.timeSignature.den))) fail()
  if (!Array.isArray(a.bars)) fail()
  for (const bar of a.bars as unknown[]) {
    if (!isObj(bar) || !isBeats(bar.beats)) fail()
  }
  return {
    readable: a.readable as boolean,
    reason: (a.reason as string | null | undefined) ?? null,
    tuning: (a.tuning as string[] | null | undefined) ?? null,
    timeSignature: (a.timeSignature as TabAnswer['timeSignature'] | undefined) ?? null,
    bars: a.bars as TabAnswer['bars'],
    confidence: a.confidence === 'high' || a.confidence === 'low' ? a.confidence : 'medium',
  }
}

const PITCH_CLASS: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
/** Reference pitches for picking each string's octave: standard tuning, then a fourth lower per extra string. */
const reference = (i: number) => [64, 59, 55, 50, 45, 40][i] ?? 40 - 5 * (i - 5)

/** Note names (high → low) as MIDI pitches, each in the octave nearest standard tuning; null if a name is not a note. */
export function tuningFromNames(names: string[]): number[] | null {
  const out: number[] = []
  for (const [i, raw] of names.entries()) {
    const m = /^([A-Ga-g])([#♯b♭]?)$/.exec(raw.trim())
    if (!m) return null
    const pc = (PITCH_CLASS[m[1]!.toUpperCase()]! + (m[2] === '#' || m[2] === '♯' ? 1 : m[2] ? -1 : 0) + 12) % 12
    const ref = reference(i)
    const below = ref - ((ref - pc + 1200) % 12)
    out.push(ref - below <= 6 ? below : below + 12)
  }
  return out
}

const DURATION_VALUE: Record<(typeof DURATIONS)[number], DurationValue> = { '1/1': 1, '1/2': 2, '1/4': 4, '1/8': 8, '1/16': 16, '1/32': 32 }

function toNote(n: TabAnswer['bars'][number]['beats'][number]['notes'][number]): Note {
  const note: Note = { string: n.string - 1, fret: n.fret }
  const semis = BENDS[n.bend ?? 'none']
  if (semis > 0) {
    note.bend = { semitones: semis }
    if (n.techniques.includes('release')) note.bend.release = true
    if (n.techniques.includes('prebend')) note.bend.pre = true
  }
  for (const t of n.techniques) {
    if (t === 'hammer' || t === 'pull') note.hammerPull = true
    else if (t === 'slide') note.slide = 'to-next'
    else if (t === 'slideOut' && note.slide !== 'to-next') note.slide = 'out'
    else if (t === 'slideIn') note.slideIn = true
    else if (t === 'vibrato') note.vibrato = true
    else if (t === 'dead') note.dead = true
    else if (t === 'ghost') note.ghost = true
    else if (t === 'letRing') note.letRing = true
    else if (t === 'harmonic') note.harmonic = true
    else if (t === 'tie') note.tieFromPrev = true
  }
  return note
}

/**
 * The bars of a readable answer as song measures (not yet in the song), the tuning the image shows
 * (or null), and notes for the user. Throws AnswerError when the answer cannot go into this song.
 */
export function answerToMeasures(a: TabAnswer, score: Score): { measures: Measure[]; tuning: number[] | null; warnings: string[] } {
  if (!a.readable) throw new AnswerError(a.reason?.trim() || 'No tab was found in the image.')
  if (a.bars.length === 0) throw new AnswerError('No bars were found in the image.')
  const warnings: string[] = []
  const strings = score.tuning.length
  let tuning: number[] | null = null
  if (a.tuning && a.tuning.length > 0) {
    if (a.tuning.length !== strings) throw new AnswerError(`The image has ${a.tuning.length} strings; the song has ${strings}.`)
    tuning = tuningFromNames(a.tuning)
    if (!tuning) warnings.push('The tuning in the image could not be read.')
  }
  const highest = Math.max(0, ...a.bars.flatMap(b => b.beats.flatMap(bt => bt.notes.map(n => n.string))))
  if (highest > strings) throw new AnswerError(`The image has ${highest} strings; the song has ${strings}.`)

  const ts = a.timeSignature
  const meter = ts && ts.num >= 1 && ts.num <= 32 && [1, 2, 4, 8, 16, 32].includes(ts.den) ? ts : { num: 4, den: 4 }
  const measures = a.bars.map((bar, bi): Measure => {
    if (bar.beats.length === 0) throw new AnswerError(`Bar ${bi + 1} in the answer is empty.`)
    const problem = barProblem(bar.beats, strings)
    if (problem) throw new AnswerError(`Bar ${bi + 1} ${problem}`)
    const beats = bar.beats.map((b): Beat => {
      const beat: Beat = {
        id: newId(),
        rest: b.rest,
        duration: { value: DURATION_VALUE[b.duration], dots: b.dotted ? 1 : 0, ...(b.triplet ? { tuplet: { n: 3, of: 2 } } : {}) },
        notes: b.rest ? [] : b.notes.map(toNote),
      }
      if (b.palmMute && !b.rest) beat.palmMute = true
      return beat
    })
    return { id: newId(), voices: [{ beats }], ...(bi === 0 ? { timeSignature: { ...meter } } : {}) }
  })
  return { measures, tuning, warnings }
}

/** "From image", or "From image 2", "From image 3"… when that name is taken. */
export function nextDraftName(score: Score, base = 'From image'): string {
  const names = new Set(score.sections.map(s => s.name))
  if (!names.has(base)) return base
  let n = 2
  while (names.has(`${base} ${n}`)) n++
  return `${base} ${n}`
}

/** Edits that add the measures as a new section right after the placement `after` (or at the end). */
export function insertDraft(score: Score, measures: Measure[], after: string | null, base?: string): Edit[] {
  const index = after === null ? -1 : score.songOrder.findIndex(p => p.id === after)
  const at = index < 0 ? score.songOrder.length : index + 1
  const sectionId = newId()
  return [
    { type: 'addSection', sectionId, name: nextDraftName(score, base), measureId: newId(), placementId: newId(), at },
    { type: 'replaceMeasures', sectionId, from: 0, count: 1, pasteId: newId(), measures },
  ]
}
