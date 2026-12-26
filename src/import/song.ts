/**
 * What every reader (text tab, Guitar Pro) makes of its source, and how that becomes a song.
 * Bars are as written; repeats and markers are kept as signs and only become sections here.
 */
import { MAX_WHAMMY } from '../core/edits'
import { newId, type Beat, type Measure, type Placement, type Score, type Section, type TimeSig, type Whammy } from '../core/model'
import { validateScore } from '../core/format'
import { effectiveTimeSig, readingOrder } from '../core/order'

export interface ImportedBar {
  time: TimeSig
  /** ids are given later */
  beats: Omit<Beat, 'id'>[]
  /** the name of the part that starts here */
  marker?: string
  repeatStart?: boolean
  /** how often the part up to here is played in all */
  repeatEnd?: number
  /** the rounds this bar is played in, from 1; missing = all */
  endings?: number[]
}
export interface ImportedTrack {
  name: string
  /** high → low */
  tuning: number[]
  capo: number
  drums: boolean
  bars: ImportedBar[]
  /** what the source has and a song here cannot hold, e.g. "grace notes" */
  leftOut: Set<string>
}
export interface ImportedSong {
  title: string
  artist: string
  keySignature: number
  tracks: ImportedTrack[]
  /** for the user, e.g. that the rhythm is a guess */
  hints: string[]
}

/** A source that cannot be read; the message is for the user. */
export class ImportError extends Error { override name = 'ImportError' }

/** What the whammy bar does, from where it is during the beat (in semitones); undefined when it does not move. */
export function whammyMove(points: number[]): Whammy | undefined {
  const far = points.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a), 0), semitones = Math.max(-MAX_WHAMMY, Math.min(MAX_WHAMMY, Math.round(far * 2) / 2))
  if (!semitones) return undefined
  return { semitones, ...(Math.abs(points[points.length - 1]!) < Math.abs(far) - 0.25 ? { back: true } : {}) }
}

export const MAX_BARS = 4000
/** In all tracks together: a small file can name the same bar over and over. */
export const MAX_BEATS = 300_000
export const TOO_MANY = 'There are too many notes in it to open.'
const MAX_ROUNDS = 16

/** Bars that always come one after the other. */
interface Run { from: number; to: number; name: string }

/**
 * The sign of an ending stands on its first bar only. It lasts up to the next ending or the closing sign;
 * what follows several endings before one closing sign belongs to every round.
 */
function withWholeEndings(bars: ImportedBar[]): ImportedBar[] {
  const out = bars.map(b => ({ ...b }))
  for (let from = 0; from < out.length;) {
    let to = from
    while (to < out.length - 1 && !out[to]!.repeatEnd && !out[to + 1]!.repeatStart) to++
    if (out[to]!.repeatEnd) {
      const signs = out.flatMap((b, i) => (i >= from && i <= to && b.endings?.length ? [i] : []))
      signs.forEach((at, k) => {
        const end = k + 1 < signs.length ? signs[k + 1]! - 1 : signs.length === 1 ? to : at
        for (let i = at + 1; i <= end; i++) out[i]!.endings = out[at]!.endings!
      })
    }
    from = to + 1
  }
  return out
}

function runsOf(bars: ImportedBar[]): Run[] {
  const runs: Run[] = [], used = new Map<string, number>()
  let base = ''
  const same = (a?: number[], b?: number[]) => (a ?? []).join() === (b ?? []).join()
  bars.forEach((b, i) => {
    const before = bars[i - 1]
    if (before && !b.marker && !b.repeatStart && !before.repeatEnd && same(before.endings, b.endings)) { runs[runs.length - 1]!.to = i; return }
    if (b.marker) base = b.marker
    // short: an ending is often one bar wide, and its name stands over it
    const ending = !b.marker && b.endings?.length ? `Ending ${b.endings.join(', ')}` : ''
    const want = ending || base || 'Part', n = (used.get(want) ?? 0) + 1
    used.set(want, n)
    runs.push({ from: i, to: i, name: ending ? (n > 1 ? `${want} (${n})` : want) : n > 1 || !base ? `${want} ${n}` : want })
  })
  return runs
}

/** The runs in the order they are played. */
function played(runs: Run[], bars: ImportedBar[]): number[] {
  const out: number[] = []
  let start = 0, round = 1, closed = -1
  for (let i = 0; i < runs.length && out.length < MAX_BARS;) {
    const first = bars[runs[i]!.from]!, last = bars[runs[i]!.to]!
    if (first.repeatStart && i > closed && i !== start) { start = i; round = 1 }
    if (!first.endings?.length || first.endings.includes(round)) out.push(i)
    if (last.repeatEnd && i > closed) {
      // the endings after a repeat sign may ask for more rounds than the sign itself
      // some songs close only the last of several endings: skipping that one still leads back
      const before = runs[i - 1] && bars[runs[i - 1]!.to]!, only = i > start && !!before?.endings?.length && !before.repeatEnd
      if (round < Math.min(MAX_ROUNDS, last.repeatEnd) && (only || !first.endings?.length || first.endings.includes(round))) { round++; i = start; continue }
      const next = runs[i + 1] && bars[runs[i + 1]!.from]!
      if (next?.endings?.length) {
        if (!first.endings?.length || first.endings.includes(round)) round++
      } else { closed = i; start = i + 1; round = 1 }
    }
    i++
  }
  return out
}

/** One track as a song. `notes` tells the user what was left out. */
export function toScore(song: ImportedSong, index: number): { score: Score; notes: string[] } {
  const track = song.tracks[index]
  if (!track?.bars.length) throw new ImportError('There are no bars in it.')
  if (track.bars.length > MAX_BARS) throw new ImportError(`It has ${track.bars.length} bars; at most ${MAX_BARS} can be opened.`)
  const bars = withWholeEndings(track.bars), runs = runsOf(bars)
  const measures: Measure[] = bars.map(b => ({ id: newId(), voices: [{ beats: (b.beats.length ? b.beats : [{ duration: { value: 1, dots: 0 } as const, rest: true, notes: [] }]).map(x => ({ ...x, id: newId() })) }] }))
  const sections: Section[] = runs.map(r => ({ id: newId(), name: r.name, measureIds: measures.slice(r.from, r.to + 1).map(m => m.id) }))
  const songOrder: Placement[] = []
  for (const i of played(runs, bars)) {
    const last = songOrder[songOrder.length - 1]
    if (last?.sectionId === sections[i]!.id && last.repeat < 16) last.repeat++
    else songOrder.push({ id: newId(), sectionId: sections[i]!.id, repeat: 1 })
  }
  // a part that is never reached (an ending for a round that does not come) is still kept
  runs.forEach((_, i) => { if (!songOrder.some(p => p.sectionId === sections[i]!.id)) songOrder.push({ id: newId(), sectionId: sections[i]!.id, repeat: 1 }) })

  // every part carries its time signature on its first bar, so it is right wherever it is played
  const equal = (a: TimeSig, b: TimeSig) => a.num === b.num && a.den === b.den
  runs.forEach(r => { for (let i = r.from; i <= r.to; i++) if (i === r.from || !equal(bars[i]!.time, bars[i - 1]!.time)) measures[i]!.timeSignature = { ...bars[i]!.time } })
  const score = validateScore({
    formatVersion: 1, meta: { title: song.title, artist: song.artist }, tuning: track.tuning, capo: track.capo,
    keySignature: song.keySignature, sections, measures, songOrder,
  })
  return { score, notes: [...song.hints, ...(track.leftOut.size ? [`Left out: ${[...track.leftOut].join(', ')}.`] : [])] }
}

/** `song` with all parts of `add` after the placement `after` (or at the end). Both need the same number of strings. */
export function addTo(song: Score, add: Score, after: string | null): Score {
  if (song.tuning.length !== add.tuning.length) throw new ImportError(`It has ${add.tuning.length} strings; the open song has ${song.tuning.length}.`)
  const names = new Set(song.sections.map(s => s.name))
  const sections = add.sections.map(s => {
    let name = s.name
    for (let n = 2; names.has(name); n++) name = `${s.name} (${n})`
    names.add(name)
    return { ...s, name }
  })
  const at = after === null ? -1 : song.songOrder.findIndex(p => p.id === after), index = at < 0 ? song.songOrder.length : at + 1
  // a part without a time signature of its own takes the one before it: that must not become the new one
  const next = song.songOrder[index], first = next && song.sections.find(s => s.id === next.sectionId)?.measureIds[0]
  const meter = first && effectiveTimeSig(song, readingOrder(song).findIndex(r => r.placementId === next.id))
  const measures = song.measures.map(m => (m.id === first && !m.timeSignature && meter ? { ...m, timeSignature: meter } : m))
  return validateScore({ ...song, sections: [...song.sections, ...sections], measures: [...measures, ...add.measures],
    songOrder: [...song.songOrder.slice(0, index), ...add.songOrder, ...song.songOrder.slice(index)] })
}
